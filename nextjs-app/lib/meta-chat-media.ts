import type { ChatAttachment } from './chat-types';
import { MetaGraphError, metaFailure, metaJson } from './meta-client';
import { isMonoOggOpus, type UploadAttachment } from './personal-attachment-send';
import type { ConnectionRecord } from './whatsapp-connection';
import { ChatError, readChatBody } from './account-chat-api';

const mb = 1024 * 1024;
const MetaMediaId = /^[0-9]{5,40}$/;
const mimeTypes: Record<ChatAttachment['kind'], RegExp> = {
  image: /^image\/(jpeg|png|webp)$/,
  video: /^video\/(mp4|3gpp)$/,
  audio: /^audio\/(aac|amr|mpeg|mp4|ogg)$/,
  voice: /^audio\/ogg$/,
  document: /^(application|text)\/[a-z0-9.+-]+$/,
  sticker: /^image\/webp$/,
};
function mimeFor(kind: ChatAttachment['kind'], raw: unknown) {
  const mime = typeof raw === 'string' ? raw.split(';')[0].trim().toLowerCase() : '';
  return kind === 'document' ? 'application/octet-stream' : mimeTypes[kind].test(mime) ? mime : '';
}

export function validateMetaAttachment(upload: UploadAttachment) {
  if (upload.kind === 'image' && upload.bytes.length > 5 * mb)
    throw new ChatError(413, 'Photos sent through Meta must be up to 5 MB.');
  if (upload.mime === 'audio/ogg' && !isMonoOggOpus(upload.bytes))
    throw new ChatError(415, 'Choose mono Ogg/Opus audio. Other Ogg codecs are not supported.');
  if (upload.mime === 'audio/wav' || /\.csv$/i.test(upload.name))
    throw new ChatError(
      415,
      'Meta does not support sending WAV or CSV here. Choose MP3/M4A audio or a PDF, TXT or Office document.',
    );
}

export async function uploadMetaAttachment(
  record: ConnectionRecord,
  version: string,
  proof: string,
  upload: UploadAttachment,
  send: typeof fetch,
) {
  const url = new URL(`https://graph.facebook.com/${version}/${record.phoneNumberId}/media`);
  url.searchParams.set('appsecret_proof', proof);
  const body = new FormData();
  const type = upload.mime === 'audio/ogg' ? 'audio/ogg; codecs=opus' : upload.mime;
  body.set('messaging_product', 'whatsapp');
  body.set('type', type);
  body.set('file', new Blob([new Uint8Array(upload.bytes)], { type }), upload.name);
  const res = await send(url, {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + record.accessToken },
    body,
    signal: AbortSignal.timeout(20000),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok || payload?.error) throw metaFailure(res.status, Number(payload?.error?.code));
  if (typeof payload?.id !== 'string' || !MetaMediaId.test(payload.id))
    throw new MetaGraphError(502, 0, 'The media ID was not returned by Meta.');
  return payload.id as string;
}

export function metaAttachmentMessage(upload: UploadAttachment, mediaId: string) {
  return {
    type: upload.kind,
    [upload.kind]: {
      id: mediaId,
      ...(upload.kind !== 'audio' && upload.caption ? { caption: upload.caption } : {}),
      ...(upload.kind === 'document' ? { filename: upload.name } : {}),
      ...(upload.kind === 'audio' && upload.voice ? { voice: true } : {}),
    },
  };
}

function metaDownloadUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 4096) return;
  try {
    const url = new URL(value);
    if (
      url.protocol === 'https:' &&
      url.hostname === 'lookaside.fbsbx.com' &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.hash &&
      /^\/whatsapp_business\/attachments\/?$/.test(url.pathname)
    )
      return url;
  } catch {
    // No fallback to an untrusted location.
  }
}

export async function downloadMetaAttachment(
  record: ConnectionRecord,
  version: string,
  mediaId: string,
  kind: ChatAttachment['kind'],
  send: typeof fetch,
  signal: AbortSignal,
  stillConnected: () => Promise<boolean>,
) {
  if (!MetaMediaId.test(mediaId)) return;
  try {
    const metadata = await metaJson(record, mediaId, send, version, undefined, {
      phone_number_id: record.phoneNumberId,
    });
    const url = metaDownloadUrl(metadata.url);
    const size = Number(metadata.file_size);
    const mime = mimeFor(kind, metadata.mime_type);
    const max =
      kind === 'document' ? 24 * mb : kind === 'image' ? 5 * mb : kind === 'sticker' ? mb : 16 * mb;
    if (
      !url ||
      !mime ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size > max ||
      metadata.id !== mediaId ||
      !(await stillConnected())
    )
      return;
    const file = await send(url, {
      headers: { Authorization: 'Bearer ' + record.accessToken },
      redirect: 'error',
      signal: AbortSignal.any([AbortSignal.timeout(18000), signal]),
    });
    if (!file.body) return;
    const downloadType = file.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (
      !file.ok ||
      (kind !== 'document' &&
        downloadType !== 'application/octet-stream' &&
        mimeFor(kind, downloadType) !== mime)
    ) {
      await file.body.cancel().catch(() => {});
      return;
    }
    const bytes = await readChatBody(file, max);
    if (bytes.byteLength !== size) return;
    return { bytes, mime };
  } catch {
    // Expiration, revocation, and missing bytes are all presented as unavailable.
  }
}

export function metaInboundAttachment(message: Record<string, any>) {
  const rawKind = message.type;
  if (
    typeof rawKind !== 'string' ||
    !['image', 'video', 'audio', 'document', 'sticker'].includes(rawKind)
  )
    return;
  const media = message[rawKind];
  if (
    !media ||
    typeof media.id !== 'string' ||
    !MetaMediaId.test(media.id) ||
    message.view_once === true ||
    media.view_once === true ||
    media.is_view_once === true
  )
    return;
  const kind = (
    rawKind === 'audio' && media.voice === true ? 'voice' : rawKind
  ) as ChatAttachment['kind'];
  const mime = mimeFor(kind, media.mime_type);
  if (!mime) return;
  const name =
    kind === 'document' && typeof media.filename === 'string'
      ? media.filename
          .replace(/[\\/\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '_')
          .trim()
          .slice(0, 180)
      : '';
  return {
    attachment: { kind, mime, ...(name ? { name } : {}), available: true } satisfies ChatAttachment,
    providerMediaId: media.id as string,
    caption: typeof media.caption === 'string' ? media.caption.slice(0, 1024) : '',
  };
}
