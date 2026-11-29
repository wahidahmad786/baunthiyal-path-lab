import { ChatError, ChatStore, readChatConnection, type ChatDocument } from './account-chat-api';
export type WhatsAppProvider = 'meta' | 'personal';
export function unchangedDocument(doc: ChatDocument) {
  return { verify: doc.name, currentDocument: { updateTime: doc.updateTime } };
}
export const providerPath = 'whatsappProvider/current';
// Keep an explicit empty choice after QR unlink so legacy Meta credential migration
// does not silently select a provider before the owner chooses one.
export function clearProviderChoice(
  store: ChatStore,
  doc: ChatDocument,
  afterQrDisconnect = false,
) {
  if (afterQrDisconnect || doc.data.qrDisconnected === true)
    return store.write(
      providerPath,
      {
        ownerId: store.uid,
        mode: null,
        locked: false,
        phone: null,
        connectedAt: null,
        qrDisconnected: true,
        updatedAt: new Date().toISOString(),
      },
      doc,
    );
  return { delete: doc.name, currentDocument: { updateTime: doc.updateTime } };
}
export async function providerDocument(store: ChatStore) {
  let doc = await store.read(providerPath);
  if (!doc) {
    const old = await readChatConnection(store);
    if (old?.verifiedAt) {
      try {
        await store.commit([
          store.write(
            providerPath,
            {
              ownerId: store.uid,
              mode: 'meta',
              locked: true,
              phone: old.phone,
              connectedAt: old.verifiedAt,
              updatedAt: new Date().toISOString(),
            },
            null,
          ),
        ]);
      } catch (e) {
        if (!(e instanceof ChatError && e.status === 409)) throw e;
      }
      doc = await store.read(providerPath);
    }
  }
  return doc;
}
/** Reserves the choice atomically before starting either external onboarding flow. */
export async function reserveProvider(store: ChatStore, mode: WhatsAppProvider) {
  const old = await providerDocument(store);
  if (old?.data.mode && old.data.mode !== mode)
    throw new ChatError(
      409,
      `This Google account already uses ${old.data.mode === 'meta' ? 'Meta Business API' : 'linked personal WhatsApp'}. Continue with that connection.`,
      'WHATSAPP_PROVIDER_LOCKED',
    );
  if (!old?.data.mode)
    await store.commit([
      store.write(
        providerPath,
        {
          ownerId: store.uid,
          mode,
          locked: false,
          phone: null,
          connectedAt: null,
          ...(old?.data.qrDisconnected === true ? { qrDisconnected: true } : {}),
          updatedAt: new Date().toISOString(),
        },
        old,
      ),
    ]);
  return (await store.read(providerPath))!;
}
export async function lockProvider(
  store: ChatStore,
  mode: WhatsAppProvider,
  phone: string,
  lease?: ChatDocument,
) {
  const old = lease ? await store.read(providerPath) : await reserveProvider(store, mode);
  if (!old || old.data.mode !== mode)
    throw new ChatError(409, 'This WhatsApp connection is no longer selected.');
  const registryWrites = [];
  if (mode === 'personal') {
    const registry = store.write(
      'unused/current',
      { ownerId: store.uid, connectedAt: old.data.connectedAt || new Date().toISOString() },
      undefined,
    );
    registry.update.name = `projects/${store.env.projectId}/databases/(default)/documents/bpl_personalConnections/${store.uid}`;
    registryWrites.push(registry);
  }
  await store.commit([
    ...(lease ? [unchangedDocument(lease)] : []),
    ...registryWrites,
    store.write(
      providerPath,
      {
        ...old.data,
        locked: true,
        phone,
        connectedAt: old.data.connectedAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      old,
    ),
  ]);
}
export async function requireMetaProvider(store: ChatStore, reserve = false) {
  const existing = await providerDocument(store);
  if (existing?.data.mode === 'personal')
    throw new ChatError(
      409,
      'This account uses linked WhatsApp. Meta templates and Meta API setup are unavailable for this connection.',
      'WHATSAPP_PROVIDER_LOCKED',
    );
  if (reserve) return reserveProvider(store, 'meta');
  return existing;
}
