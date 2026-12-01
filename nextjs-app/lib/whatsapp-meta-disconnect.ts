import {
  ChatError,
  ChatStore,
  readChatConnectionEntry,
  type ChatDocument,
} from './account-chat-api';
import { embeddedSignupSessionPath } from './whatsapp-connection';
import { providerPath } from './whatsapp-provider';

function deleteExact(doc: ChatDocument) {
  return { delete: doc.name, currentDocument: { updateTime: doc.updateTime } };
}

/** Remove this owner's CRM connection only. Leave Meta's WABA, app and number untouched. */
export async function disconnectMeta(store: ChatStore, expectedPhoneNumberId: string) {
  const [binding, connection, session, status] = await Promise.all([
    store.read(providerPath),
    readChatConnectionEntry(store),
    store.read(embeddedSignupSessionPath),
    store.read('inboxStatus/webhook'),
  ]);
  if (binding?.data.mode === 'personal')
    throw new ChatError(409, 'This workspace uses linked QR WhatsApp, not Meta.');
  if (!connection) return;
  if (connection.record.phoneNumberId !== expectedPhoneNumberId)
    throw new ChatError(409, 'The connected number changed. Refresh before disconnecting.');

  // Earlier Embedded Signup versions could save a copy of the connection envelope with its PIN.
  const registration = await store.read(
    `integrationSecrets/registration-${connection.record.phoneNumberId}`,
  );
  await store.commit([
    deleteExact(connection.document),
    // Invalidate a popup that was prepared before disconnecting; it must be reopened.
    ...(session ? [deleteExact(session)] : []),
    ...(status ? [deleteExact(status)] : []),
    ...(registration ? [deleteExact(registration)] : []),
    store.write(
      providerPath,
      {
        ownerId: store.uid,
        mode: null,
        locked: false,
        phone: null,
        connectedAt: null,
        ...(binding?.data.qrDisconnected === true ? { qrDisconnected: true } : {}),
        updatedAt: new Date().toISOString(),
      },
      binding,
    ),
  ]);
}
