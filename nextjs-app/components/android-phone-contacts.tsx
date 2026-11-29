'use client';
import { useRef, useState } from 'react';
import { ContactRound } from 'lucide-react';
import { normalizePhone } from '@/lib/domain';
import { accountApi, Notice } from './ui';

type PhoneContact = { name?: string[]; tel?: string[] };
type PhoneBook = {
  select(fields: string[], options: { multiple: boolean }): Promise<PhoneContact[]>;
};
type Report = { imported: number; duplicates: number; incomplete: boolean };

export default function AndroidPhoneContacts({
  accountMode,
  refresh,
}: {
  accountMode: boolean;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);

  async function pickAndSave() {
    if (lock.current) return;
    setError('');
    setMessage('');
    const picker = (navigator as Navigator & { contacts?: PhoneBook }).contacts;
    if (!picker?.select) {
      setError('Phone contact selection is unavailable. Update Chrome, or use Add customer below.');
      return;
    }
    lock.current = true;
    setBusy(true);
    let imported = 0,
      duplicates = 0,
      skipped = 0;
    let saving = false;
    try {
      const chosen = await picker.select(['name', 'tel'], { multiple: true });
      if (!chosen.length) return;
      const entries = new Map<string, string>();
      for (const person of chosen) {
        if (!person.tel?.length) skipped++;
        for (const raw of person.tel || []) {
          try {
            const phone = normalizePhone(raw.trim().replace(/^0(?=\d{10}$)/, ''));
            const name = person.name
              ?.find((n) => n.trim())
              ?.trim()
              .slice(0, 120);
            entries.set(phone, name && name.length >= 2 ? name : '+' + phone);
          } catch {
            skipped++;
          }
        }
      }
      const contacts = [...entries].map(([phone, name]) => ({ phone, name }));
      saving = true;
      if (accountMode) {
        for (let start = 0; start < contacts.length; start += 1000) {
          const report = await accountApi<Report>('account/customers/import', {
            source: 'phone',
            contacts: contacts.slice(start, start + 1000),
          });
          imported += report.imported;
          duplicates += report.duplicates;
          if (report.incomplete)
            throw new Error('Import interrupted. Select the contacts again to retry safely.');
        }
      } else {
        for (const contact of contacts) {
          const response = await fetch('/api/customers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...contact,
              marketingConsent: false,
              consentSource: 'Phone contact import',
            }),
          });
          if (response.status === 409) duplicates++;
          else if (response.ok) imported++;
          else
            throw new Error('Could not finish saving. Select the contacts again to retry safely.');
        }
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setError(
        saving
          ? e instanceof Error
            ? e.message
            : 'Could not finish saving contacts.'
          : 'Contact access was cancelled or unavailable. You can try again or add a customer manually.',
      );
    } finally {
      if (saving) {
        setMessage(
          `${imported} added · ${duplicates} already saved · ${skipped} missing or invalid numbers`,
        );
        if (imported)
          await refresh().catch(() =>
            setError('Saved contacts. Refresh the list to see the latest records.'),
          );
      }
      setBusy(false);
      lock.current = false;
    }
  }

  return (
    <section className="phone-import">
      <div>
        <h2>Phone contacts</h2>
        <p>
          Choose names and numbers to save to this workspace. Marketing permission stays separate.
        </p>
      </div>
      <button className="button primary" disabled={busy} onClick={pickAndSave}>
        <ContactRound size={18} />
        {busy ? 'Importing…' : 'Import from phone'}
      </button>
      {message && <Notice>{message}</Notice>}
      {error && <Notice error>{error}</Notice>}
    </section>
  );
}
