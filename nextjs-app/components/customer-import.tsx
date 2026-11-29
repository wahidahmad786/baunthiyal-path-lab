'use client';

import { useRef, useState } from 'react';
import { accountApi, Field, Modal, Notice, Submit } from './ui';
import { campaignCsvMaxBytes, campaignSelectionLimit, parseCampaignCsv } from '@/lib/campaign-csv';

export default function CustomerImport({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [csv, setCsv] = useState<ReturnType<typeof parseCampaignCsv> | null>(null);
  const [selected, setSelected] = useState(new Set<string>());
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    imported: number;
    duplicates: number;
    incomplete: boolean;
  }>();
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const revision = useRef(0);

  async function read(file: File) {
    const current = ++revision.current;
    setReading(true);
    setError('');
    setResult(undefined);
    setCsv(null);
    setSelected(new Set());
    try {
      if (!file.name.toLowerCase().endsWith('.csv') || file.size > campaignCsvMaxBytes)
        throw new Error('Choose a CSV no larger than 1 MB.');
      const parsed = parseCampaignCsv(await file.text());
      if (current === revision.current) setCsv(parsed);
    } catch (e) {
      if (current === revision.current)
        setError(e instanceof Error ? e.message : 'Unable to read CSV.');
    } finally {
      if (current === revision.current) setReading(false);
    }
  }

  async function save() {
    if (!csv || !selected.size || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError('');
    setResult(undefined);
    try {
      const contacts = [...selected].map((phone) => ({
        phone,
        name: csv.names.get(phone) || `+${phone}`,
      }));
      const report = await accountApi<NonNullable<typeof result>>('account/customers/import', {
        contacts,
      });
      setResult(report);
      if (!report.incomplete) setSelected(new Set());
      if (report.imported || report.incomplete) await onSaved();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Unable to confirm the import. You can safely retry.',
      );
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      wide
      title="Import contacts"
      onClose={() => {
        if (!pending.current) onClose();
      }}
    >
      <div className="modal-body">
        <Field
          label="Upload contacts CSV"
          hint="Use a Phone column, with optional Name. Include country codes for numbers outside India."
        >
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={saving}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (file) void read(file);
            }}
          />
        </Field>
        <Notice>
          New contacts are saved without marketing consent. Existing contacts and preferences stay
          unchanged. No messages are sent.
        </Notice>
        {reading && <p role="status">Reading CSV…</p>}
        {error && <Notice error>{error}</Notice>}
        {result && (
          <Notice error={result.incomplete}>
            {result.imported} added · {result.duplicates} already saved.
            {result.incomplete &&
              ' Import stopped before finishing. Retry safely to save any remaining contacts.'}
          </Notice>
        )}
        {csv && (
          <>
            <div className="section-heading">
              <strong>
                {selected.size} selected · {csv.phones.size} valid
              </strong>
              <button
                className="text-button"
                type="button"
                disabled={saving || !csv.phones.size || csv.phones.size > campaignSelectionLimit}
                onClick={() =>
                  setSelected(selected.size === csv.phones.size ? new Set() : new Set(csv.phones))
                }
              >
                {selected.size && selected.size === csv.phones.size
                  ? 'Clear selection'
                  : 'Select all valid contacts'}
              </button>
            </div>
            <p>
              {csv.invalid} invalid · {csv.duplicate} duplicates in file
            </p>
            {csv.phones.size > campaignSelectionLimit && (
              <Notice>Use a smaller file or select up to 1,000 contacts at a time.</Notice>
            )}
            <div className="checkbox-list">
              {[...csv.phones].map((phone) => (
                <label className="check-label" key={phone}>
                  <input
                    type="checkbox"
                    checked={selected.has(phone)}
                    disabled={
                      saving || (!selected.has(phone) && selected.size >= campaignSelectionLimit)
                    }
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(phone);
                      else next.delete(phone);
                      setSelected(next);
                    }}
                  />
                  <span>
                    {csv.names.get(phone) ? `${csv.names.get(phone)} · +${phone}` : `+${phone}`}
                  </span>
                </label>
              ))}
            </div>
            <form
              className="modal-actions"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <Submit busy={saving} disabled={!selected.size || reading}>
                Save {selected.size} contacts
              </Submit>
            </form>
          </>
        )}
      </div>
    </Modal>
  );
}
