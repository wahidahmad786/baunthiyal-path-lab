import type { ChatMessage } from './chat-types';

function normalized(value: string) {
  return value.normalize('NFC').trim().toLowerCase();
}

export function matchesInboxContact(name: string, phone: string, search: string) {
  const query = normalized(search);
  if (!query || normalized(`${name} ${phone}`).includes(query)) return true;
  const digits = query.replace(/\D/g, '');
  return (
    digits.length >= 3 && /^[+\d\s().-]+$/.test(query) && phone.replace(/\D/g, '').includes(digits)
  );
}

export function findInboxMessages(messages: readonly ChatMessage[], search: string) {
  const query = normalized(search);
  if (!query) return [];
  return messages.filter((message) => normalized(message.text || '').includes(query)).reverse();
}
