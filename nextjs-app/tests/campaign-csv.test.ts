import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCampaignCsv, matchCampaignCsv } from '../lib/campaign-csv';
import type { Customer } from '../lib/domain';

test('reads UTF-8 BOM, quoted CSV fields, and deduplicates formatted phones', () => {
  const list = parseCampaignCsv(
    '\uFEFFName,WhatsApp_Number\r\n"One, Test",+91 98765-43210\r\n"Two ""Test""",9876543210\r\nBad,no\r\n',
  );
  assert.deepEqual([...list.phones], ['919876543210']);
  assert.equal(list.duplicate, 1);
  assert.equal(list.invalid, 1);
});
test('matches only existing unique opted-in customers inside this CSV', () => {
  const list = parseCampaignCsv('phone\n9876543210\n9876543211\n9876543212\n9876543213');
  const customer = (id: string, phone: string, status: Customer['marketing']['status']) =>
    ({ id, phone, marketing: { status } }) as Customer;
  const result = matchCampaignCsv(list, [
    customer('yes', '+919876543210', 'opted_in'),
    customer('no', '919876543211', 'opted_out'),
    customer('duplicate-a', '919876543212', 'opted_in'),
    customer('duplicate-b', '919876543212', 'opted_out'),
    customer('outside', '919876543214', 'opted_in'),
  ]);
  assert.deepEqual([...result.ids], ['yes']);
  assert.equal(result.ineligible, 2);
  assert.equal(result.unmatched, 1);
});
test('rejects malformed and ambiguous columns rather than using another number', () => {
  assert.throws(() => parseCampaignCsv('phone,mobile\n9876543210,1234567890'), /exactly one/);
  assert.throws(() => parseCampaignCsv('phone\n"9876543210'), /unfinished/);
  assert.throws(() => parseCampaignCsv('phone\n'), /no contacts/);
  assert.equal(parseCampaignCsv('name,phone\nTest,9876543210,unexpected').invalid, 1);
});
test('handles a 500-contact campaign file', () => {
  const list = parseCampaignCsv(
    'Phone\n' + Array.from({ length: 500 }, (_, i) => 9000000000 + i).join('\n'),
  );
  assert.equal(list.phones.size, 500);
  assert.equal(list.invalid, 0);
});
