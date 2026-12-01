import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { deleteApp } from 'firebase-admin/app';
import { chatHash, handleAccountChat } from '../lib/account-chat-api';
import type { ChatEnvironment } from '../lib/chat-types';
import { clearServiceTokenCacheForTests } from '../lib/google-service-account';
import { auth, adminApp, db } from '../lib/server/firebase';
import { type ConnectionRecord, encryptConnection } from '../lib/whatsapp-connection';
import { handleWhatsAppWebhook } from '../lib/whatsapp-webhook';

process.env.FIREBASE_PROJECT_ID ||= process.env.GCLOUD_PROJECT;
if (
  process.env.FIREBASE_PROJECT_ID !== 'demo-bpl' ||
  !process.env.FIREBASE_AUTH_EMULATOR_HOST ||
  !process.env.FIRESTORE_EMULATOR_HOST
)
  throw new Error('Meta attachment tests require isolated demo-bpl emulators.');

const origin = 'https://lab.example.test';
const owner = 'meta-media-owner',
  other = 'meta-media-other';
const phone = '14155550131';
const credentials: ConnectionRecord = {
  phone: '+14155550132',
  phoneNumberId: '123456780',
  businessAccountId: '987654320',
  appId: '555555550',
  accessToken: 'emulator-meta-media-access-token',
  appSecret: 'emulator-meta-media-app-secret',
  verifyToken: 'emulator-meta-media-webhook-token',
  verifiedAt: new Date().toISOString(),
  verifiedName: 'Emulator Media Lab',
};
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jYc0AAAAASUVORK5CYII=',
  'base64',
);
const oggIdentification = Buffer.alloc(47);
oggIdentification.write('OggS', 0);
oggIdentification[5] = 2;
oggIdentification[26] = 1;
oggIdentification[27] = 19;
oggIdentification.write('OpusHead', 28);
oggIdentification[36] = 1;
oggIdentification[37] = 1;
const tokens: Record<string, string> = {};
let env: ChatEnvironment;
let id: string;
let uploadCalls = 0;
let messageCalls = 0;
let downloadCalls = 0;
let rejectUpload = false;
let badUrl = false;
let reconnectDuringUpload = false;
let posted: any;
let uploadedMime: string | undefined;
const transport: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  if (url.hostname === 'oauth2.googleapis.com')
    return Response.json({ access_token: 'owner', expires_in: 3600 });
  if (url.hostname === 'graph.facebook.com') {
    assert.equal(
      (init?.headers as Record<string, string>).Authorization,
      'Bearer ' + credentials.accessToken,
    );
    assert.match(url.searchParams.get('appsecret_proof') || '', /^[a-f0-9]{64}$/);
    assert.equal(init?.redirect, 'error');
    if (url.pathname === '/v23.0/123456780/media') {
      uploadCalls++;
      assert.equal(init?.method, 'POST');
      assert.ok(init.body instanceof FormData);
      assert.equal(init.body.get('messaging_product'), 'whatsapp');
      const uploaded = init.body.get('file');
      assert.ok(uploaded instanceof File);
      uploadedMime = uploaded.type;
      assert.equal(init.body.get('type'), uploaded.type);
      if (reconnectDuringUpload)
        await db()
          .collection('bpl_whatsappConnections')
          .doc(owner)
          .update({ updatedAt: new Date() });
      if (rejectUpload)
        return Response.json(
          { error: { code: 131053, message: credentials.accessToken } },
          { status: 400 },
        );
      return Response.json({ id: '123456789012300' });
    }
    if (url.pathname === '/v23.0/123456780/messages') {
      messageCalls++;
      posted = JSON.parse(String(init?.body));
      assert.equal(posted.to, phone);
      assert.equal(posted.messaging_product, 'whatsapp');
      return Response.json({ messages: [{ id: 'wamid.media-test.' + messageCalls }] });
    }
    assert.match(url.pathname, /^\/v23\.0\/12345678901230[01]$/);
    assert.equal(url.searchParams.get('phone_number_id'), credentials.phoneNumberId);
    return Response.json({
      id: url.pathname.split('/').at(-1),
      mime_type: 'image/png',
      file_size: png.length,
      url: badUrl
        ? 'https://unsafe.example.test/whatsapp_business/attachments'
        : 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=123456789012300',
    });
  }
  if (url.hostname === 'lookaside.fbsbx.com') {
    downloadCalls++;
    assert.equal(init?.redirect, 'error');
    assert.equal(
      (init?.headers as Record<string, string>).Authorization,
      'Bearer ' + credentials.accessToken,
    );
    return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
  }
  assert.equal(
    url.hostname,
    '127.0.0.1',
    'No real external provider calls are allowed in this fixture',
  );
  return fetch(input, init);
};

function upload(file: File, requestId = crypto.randomUUID(), caption = '', asVoice = false) {
  const body = new FormData();
  body.set('file', file);
  body.set('requestId', requestId);
  if (caption) body.set('caption', caption);
  if (asVoice) body.set('voice', 'true');
  return new Request(origin + '/api/account/inbox/' + id + '/send-attachment', {
    method: 'POST',
    headers: { Origin: origin, Authorization: 'Bearer ' + tokens[owner] },
    body,
  });
}
function request(path: string, uid = owner) {
  return new Request(origin + '/api/account/inbox/' + id + path, {
    headers: { Authorization: 'Bearer ' + tokens[uid] },
  });
}
const image = () => new File([new Uint8Array(png)], 'photo.png', { type: 'image/png' });

before(async () => {
  clearServiceTokenCacheForTests();
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const key = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString(
    'base64',
  );
  env = {
    projectId: 'demo-bpl',
    apiKey: 'emulator-only',
    encryptionKey: 'd'.repeat(64),
    appOrigin: origin,
    authOrigin:
      'http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST + '/identitytoolkit.googleapis.com',
    firestoreOrigin: 'http://' + process.env.FIRESTORE_EMULATOR_HOST,
    serviceAccountJson: JSON.stringify({
      type: 'service_account',
      client_email: 'inbox@demo-bpl.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\n' + key + '\n-----END PRIVATE KEY-----\n',
    }),
    webhookBaseUrl: 'https://callback.example.test',
    webhookPublicReady: true,
  };
  for (const uid of [owner, other]) {
    const email = uid + '@example.test',
      password = 'emulator-only-password';
    await auth().createUser({ uid, email, emailVerified: true, password });
    const result = await fetch(
      env.authOrigin + '/v1/accounts:signInWithPassword?key=emulator-only',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      },
    );
    tokens[uid] = (await result.json()).idToken;
    assert.ok(tokens[uid]);
  }
  id = (await chatHash(phone)).slice(0, 32);
  const envelope = await encryptConnection(credentials, owner, env.encryptionKey);
  await db()
    .collection('bpl_whatsappConnections')
    .doc(owner)
    .set({ ownerId: owner, ...envelope, updatedAt: new Date() });
  const body = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: credentials.phoneNumberId },
              messages: [
                {
                  id: 'wamid.meta-test.inbound',
                  from: phone,
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: 'image',
                  image: {
                    id: '123456789012301',
                    mime_type: 'image/png',
                    caption: 'Test inbound image',
                    url: 'https://unsafe.example.test/unused',
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const signature = createHmac('sha256', credentials.appSecret).update(body).digest('hex');
  const webhook = await handleWhatsAppWebhook(
    new Request(origin + '/webhook/' + owner, {
      method: 'POST',
      headers: { 'x-hub-signature-256': 'sha256=' + signature },
      body,
    }),
    owner,
    env,
    transport,
  );
  assert.equal(webhook.status, 200, await webhook.text());
});
after(() => deleteApp(adminApp()));

test('accepts Meta photos and keeps the provider media private and the request idempotent', async () => {
  const requestId = crypto.randomUUID();
  const first = await handleAccountChat(upload(image(), requestId, 'Test photo'), env, transport);
  assert.equal(first.status, 201, await first.clone().text());
  const { message } = await first.json();
  assert.deepEqual(posted.image, { id: '123456789012300', caption: 'Test photo' });
  assert.equal(uploadedMime, 'image/png');
  assert.equal(message.attachment.available, true);
  assert.equal(message.providerMediaId, undefined);
  const repeat = await handleAccountChat(upload(image(), requestId, 'Test photo'), env, transport);
  assert.equal(repeat.status, 200);
  assert.equal(uploadCalls, 1);
  assert.equal(messageCalls, 1);
  const attachmentPath = '/messages/' + message.id + '/attachment';
  const file = await handleAccountChat(request(attachmentPath), env, transport);
  assert.equal(file.status, 200, await file.clone().text());
  assert.equal(file.headers.get('Content-Type'), 'image/png');
  assert.equal(file.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
  assert.equal(
    (await handleAccountChat(request(attachmentPath, other), env, transport)).status,
    404,
  );
  assert.equal(downloadCalls, 1);
});

test('stores signed inbound image metadata and refuses to send provider credentials to unexpected hosts', async () => {
  const response = await handleAccountChat(request(''), env, transport);
  assert.equal(response.status, 200, await response.clone().text());
  const { messages } = await response.json();
  const inbound = messages.find((m: any) => m.direction === 'inbound');
  assert.equal(inbound.attachment.available, true);
  assert.equal(inbound.text, 'Test inbound image');
  assert.equal(inbound.providerMediaId, undefined);
  badUrl = true;
  try {
    const invalid = await handleAccountChat(
      request('/messages/' + inbound.id + '/attachment'),
      env,
      transport,
    );
    assert.equal(invalid.status, 404);
    assert.equal(downloadCalls, 1);
  } finally {
    badUrl = false;
  }
});

test('voice is transmitted as Ogg/Opus, and unsupported uploads never start a message', async () => {
  const draft = new File([new Uint8Array(oggIdentification)], 'voice.ogg', { type: 'audio/ogg' });
  const voice = await handleAccountChat(upload(draft, undefined, '', true), env, transport);
  assert.equal(voice.status, 201, await voice.clone().text());
  assert.deepEqual(posted.audio, { id: '123456789012300', voice: true });
  assert.equal(uploadedMime, 'audio/ogg; codecs=opus');
  const { message } = await voice.json();
  assert.equal(message.attachment.kind, 'voice');
  const beforeUpload = uploadCalls,
    beforeSend = messageCalls;
  assert.equal(
    (
      await handleAccountChat(
        upload(new File(['bad'], 'bad.png', { type: 'image/png' })),
        env,
        transport,
      )
    ).status,
    415,
  );
  assert.equal(
    (await handleAccountChat(upload(image(), undefined, '', true), env, transport)).status,
    415,
  );
  assert.equal(
    (
      await handleAccountChat(
        upload(new File(['a,b'], 'data.csv', { type: 'text/csv' })),
        env,
        transport,
      )
    ).status,
    415,
  );
  assert.equal(uploadCalls, beforeUpload);
  assert.equal(messageCalls, beforeSend);
});

test('posts documents and videos with only the documented attachment fields', async () => {
  const pdf = new File(['%PDF-1.4\n% Test fixture'], 'fixture.pdf', { type: 'application/pdf' });
  const document = await handleAccountChat(
    upload(pdf, undefined, 'Fixture document'),
    env,
    transport,
  );
  assert.equal(document.status, 201, await document.clone().text());
  assert.deepEqual(posted.document, {
    id: '123456789012300',
    filename: 'fixture.pdf',
    caption: 'Fixture document',
  });
  assert.equal(uploadedMime, 'application/pdf');
  const video = new File(['0000ftypmp420000'], 'fixture.mp4', { type: 'video/mp4' });
  const added = await handleAccountChat(upload(video, undefined, 'Fixture video'), env, transport);
  assert.equal(added.status, 201, await added.clone().text());
  assert.deepEqual(posted.video, { id: '123456789012300', caption: 'Fixture video' });
  assert.equal(uploadedMime, 'video/mp4');
});

test('an upload failure or changed connection never sends a WhatsApp message', async () => {
  const initialSend = messageCalls;
  rejectUpload = true;
  try {
    const refused = await handleAccountChat(upload(image()), env, transport);
    assert.equal(refused.status, 400);
    assert.ok(!(await refused.text()).includes(credentials.accessToken));
  } finally {
    rejectUpload = false;
  }
  reconnectDuringUpload = true;
  try {
    const refused = await handleAccountChat(upload(image()), env, transport);
    assert.equal(refused.status, 400);
    assert.match(await refused.text(), /No message was sent/);
  } finally {
    reconnectDuringUpload = false;
  }
  assert.equal(messageCalls, initialSend);
});

test('closed Meta reply window stops even the media upload', async () => {
  await db()
    .collection('bpl_customerWorkspaces')
    .doc(owner)
    .collection('conversations')
    .doc(id)
    .update({ lastInboundAt: new Date(Date.now() - 25 * 60 * 60 * 1000) });
  const initial = uploadCalls;
  const refused = await handleAccountChat(upload(image()), env, transport);
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).code, 'WHATSAPP_WINDOW_CLOSED');
  assert.equal(uploadCalls, initial);
});
