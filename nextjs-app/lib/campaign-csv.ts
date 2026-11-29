import { normalizePhone, type Customer } from './domain';

export const campaignCsvMaxBytes = 1024 * 1024;
export const campaignCsvMaxRows = 5000;
export const campaignSelectionLimit = 1000;

function records(csv: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  let closedQuote = false;
  const emit = () => {
    row.push(value.trim());
    if (row.some(Boolean)) rows.push(row);
    if (rows.length > campaignCsvMaxRows + 1)
      throw new Error('Use a CSV with at most 5,000 contact rows.');
    row = [];
    value = '';
    closedQuote = false;
  };
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) {
      if (c === '"' && csv[i + 1] === '"') {
        value += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closedQuote = true;
      } else value += c;
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && csv[i + 1] === '\n') i++;
      emit();
    } else if (c === ',') {
      row.push(value.trim());
      value = '';
      closedQuote = false;
    } else if (c === '"' && !closedQuote && !value.trim()) {
      value = '';
      quoted = true;
    } else if (c === '"' || closedQuote) {
      if (!closedQuote || (c !== ' ' && c !== '\t'))
        throw new Error('This CSV has invalid quotes.');
    } else value += c;
  }
  if (quoted) throw new Error('This CSV has an unfinished quoted field.');
  emit();
  return rows;
}

function phone(raw: string) {
  if (!/^[+]?\d[\d\s()+-]*$/.test(raw.trim())) return null;
  try {
    return normalizePhone(raw);
  } catch {
    return null;
  }
}

export function parseCampaignCsv(text: string) {
  const [headers, ...rows] = records(text.replace(/^\uFEFF/, ''));
  const aliases = new Set([
    'phone',
    'phone number',
    'mobile',
    'mobile number',
    'whatsapp',
    'whatsapp number',
    'number',
  ]);
  const columns =
    headers?.flatMap((header, i) =>
      aliases.has(header.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')) ? [i] : [],
    ) || [];
  if (columns.length !== 1)
    throw new Error('Use a CSV with exactly one phone column, for example: Phone.');
  if (!rows.length) throw new Error('The CSV contains no contacts.');
  if (rows.length > campaignCsvMaxRows)
    throw new Error('Use a CSV with at most 5,000 contact rows.');
  const phones = new Set<string>();
  const names = new Map<string, string>();
  const nameColumn = headers.findIndex((h) => /^(name|full name|contact name)$/i.test(h));
  let invalid = 0;
  let duplicate = 0;
  for (const row of rows) {
    if (row.length !== headers.length) {
      invalid++;
      continue;
    }
    const number = phone(row[columns[0]] || '');
    if (!number) invalid++;
    else if (phones.has(number)) duplicate++;
    else {
      phones.add(number);
      const name = row[nameColumn]
        ?.replace(/[\r\n\t]+/g, ' ')
        .trim()
        .slice(0, 120);
      if (name && name.length >= 2) names.set(number, name);
    }
  }
  return { phones, names, invalid, duplicate };
}

export function matchCampaignCsv(
  input: ReturnType<typeof parseCampaignCsv>,
  customers: Pick<Customer, 'id' | 'phone' | 'marketing'>[],
) {
  const matches = new Map<string, typeof customers>();
  for (const customer of customers) {
    const number = phone(customer.phone);
    if (!number || !input.phones.has(number)) continue;
    const matched = matches.get(number) || [];
    matched.push(customer);
    matches.set(number, matched);
  }
  const ids = new Set<string>();
  let ineligible = 0;
  for (const matching of matches.values()) {
    // Conflicting customer records must be resolved before that number can be selected.
    if (matching.length === 1 && matching[0].marketing?.status === 'opted_in')
      ids.add(matching[0].id);
    else ineligible++;
  }
  return { ids, ineligible, unmatched: input.phones.size - matches.size };
}
