import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatMessage } from '../lib/chat-types';
import { findInboxMessages, matchesInboxContact } from '../lib/inbox-navigation';

function message(id: string, text: string): ChatMessage {
  return { id, text, type: 'text', direction: 'inbound', status: 'received', createdAt: '' };
}

test('chat search matches names and differently formatted phone numbers', () => {
  assert.ok(matchesInboxContact('Pooja Jain', '919876543210', '  POOJA  '));
  assert.ok(matchesInboxContact('Pooja Jain', '919876543210', '+91 98765-43210'));
  assert.ok(matchesInboxContact('Pooja Jain', '919876543210', '(98765) 432'));
  assert.equal(matchesInboxContact('Pooja Jain', '919876543210', 'Pooja543210'), false);
  assert.equal(matchesInboxContact('Pooja Jain', '919876543210', '+1 555-9875'), false);
});

test('message search finds loaded text case-insensitively and in newest-first order', () => {
  const messages = [
    message('old', 'रिपोर्ट तैयार है: Café'),
    message('middle', 'Report: ready'),
    message('recent', 'A second CAFÉ message'),
  ];
  assert.deepEqual(
    findInboxMessages(messages, '  CAFE\u0301 ').map((m) => m.id),
    ['recent', 'old'],
  );
  assert.deepEqual(
    findInboxMessages(messages, 'रिपोर्ट').map((m) => m.id),
    ['old'],
  );
  assert.deepEqual(findInboxMessages(messages, '   '), []);
  assert.deepEqual(findInboxMessages(messages, 'not there'), []);
  assert.deepEqual(
    messages.map((m) => m.id),
    ['old', 'middle', 'recent'],
  );
});
