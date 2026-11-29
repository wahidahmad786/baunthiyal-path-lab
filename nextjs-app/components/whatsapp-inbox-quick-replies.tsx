'use client';

import { useEffect, useRef, useState } from 'react';
import { FileText, Pencil, Plus, Search, X, Zap } from 'lucide-react';
import type { QuickReply } from '@/lib/crm-types';
import { workspacePath } from './team-conversation-tools';
import { accountApi } from './ui';
import styles from './whatsapp-inbox.module.css';

const starterReplies: QuickReply[] = [
  { id: 'starter-greeting', title: 'Greeting', text: 'Hello! How can we help you today?' },
  {
    id: 'starter-follow-up',
    title: 'Follow up',
    text: 'Thanks for your message. We’ll get back to you shortly.',
  },
  {
    id: 'starter-call',
    title: 'Call back',
    text: 'Please let us know a suitable time to call you.',
  },
];

export const replySlug = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');

export function slashShortcut(draft: string) {
  const start = draft.lastIndexOf('\n') + 1;
  const line = draft.slice(start);
  const slash = /^\s*\/([\p{L}\p{M}\p{N}_-]*)$/u.exec(line);
  return slash && { start, query: slash[1] };
}

export function draftWithQuickReply(draft: string, reply: string, useSlash: boolean) {
  const shortcut = useSlash ? slashShortcut(draft) : null;
  if (shortcut) return draft.slice(0, shortcut.start) + reply;
  return draft.trimEnd() ? draft.trimEnd() + '\n' + reply : reply;
}

export default function InboxQuickReplies({
  mode,
  slashQuery,
  workspace,
  replies,
  eligibleToManage,
  onClose,
  onInsert,
  onSaved,
}: {
  mode: 'manual' | 'slash';
  slashQuery: string;
  workspace: string;
  replies: QuickReply[];
  eligibleToManage: boolean;
  onClose: () => void;
  onInsert: (reply: QuickReply) => boolean;
  onSaved: (reply: QuickReply) => void;
}) {
  const active = useRef(true);
  const editorTitle = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<{ id?: string; title: string; text: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (mode === 'manual') search.current?.focus();
  }, [mode]);
  useEffect(() => {
    if (editor) editorTitle.current?.focus();
    // Only move focus when opening the editor, not while editing its fields.
  }, [!!editor]);

  async function saveReply() {
    if (!editor || !eligibleToManage || saving.current) return;
    const title = editor.title.trim();
    const text = editor.text.trim();
    if (!title || !text) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const reply = await accountApi<QuickReply>(
        workspacePath(
          'account/team/quick-replies' + (editor.id ? '/' + encodeURIComponent(editor.id) : ''),
          workspace,
        ),
        { title, text },
      );
      if (!active.current) return;
      onSaved(reply);
      setEditor(null);
    } catch (e) {
      if (active.current)
        setError(e instanceof Error ? e.message : 'Could not save this quick reply.');
    } finally {
      saving.current = false;
      if (active.current) setBusy(false);
    }
  }

  const searchValue = (mode === 'slash' ? slashQuery : query).trim().toLowerCase();
  const matches = (reply: QuickReply) =>
    !searchValue ||
    `${reply.title}\n/${replySlug(reply.title)}\n${reply.text}`.toLowerCase().includes(searchValue);
  const visibleReplies = replies.filter(matches);
  const visibleStarters = !replies.length ? starterReplies.filter(matches) : [];

  function replyItem(reply: QuickReply, editable: boolean) {
    return (
      <li className={styles.quickReplyRow} key={reply.id}>
        <button
          type="button"
          className={styles.quickReplyChoice}
          onClick={() => {
            setError('');
            if (!onInsert(reply))
              setError('The combined draft is too long. Shorten it and try again.');
          }}
          aria-label={`Insert ${reply.title} into draft`}
        >
          <FileText size={17} aria-hidden="true" />
          <span>
            <strong>{reply.title}</strong>
            <small>{reply.text}</small>
          </span>
          {!!replySlug(reply.title) && <code>/{replySlug(reply.title)}</code>}
        </button>
        {eligibleToManage && editable && (
          <button
            type="button"
            className={styles.iconAction}
            aria-label={`Edit ${reply.title}`}
            title="Edit quick reply"
            onClick={() => {
              setError('');
              setEditor(reply);
            }}
          >
            <Pencil size={15} aria-hidden="true" />
          </button>
        )}
      </li>
    );
  }

  return (
    <section
      id="whatsapp-quick-replies"
      className={styles.quickReplyPanel}
      aria-labelledby="whatsapp-quick-replies-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (!busy) onClose();
        }
      }}
    >
      <div className={styles.quickReplyHeader}>
        <h4 id="whatsapp-quick-replies-title">
          <Zap size={16} aria-hidden="true" /> Quick replies
        </h4>
        {eligibleToManage && !editor && (
          <button
            type="button"
            className={styles.quickReplyAdd}
            onClick={() => {
              setError('');
              setEditor({ title: '', text: '' });
            }}
          >
            <Plus size={16} aria-hidden="true" /> New
          </button>
        )}
        <button
          type="button"
          className={styles.iconAction}
          disabled={busy}
          onClick={onClose}
          aria-label="Close quick replies"
          title="Close quick replies"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {error && (
        <p className={styles.quickReplyError} role="alert">
          {error}
        </p>
      )}
      {editor ? (
        <form
          className={styles.quickReplyEditor}
          onSubmit={(e) => {
            e.preventDefault();
            void saveReply();
          }}
        >
          <label>
            Name
            <input
              ref={editorTitle}
              maxLength={60}
              required
              value={editor.title}
              disabled={busy}
              onChange={(event) => setEditor({ ...editor, title: event.target.value })}
            />
          </label>
          <label>
            Reply text
            <textarea
              rows={3}
              maxLength={2000}
              required
              value={editor.text}
              disabled={busy}
              onChange={(event) => setEditor({ ...editor, text: event.target.value })}
            />
          </label>
          <p>
            Saved replies are shared with authorized workspace staff. Keep customer details out of
            them.
          </p>
          <div>
            <button
              type="button"
              className="button secondary small-button"
              disabled={busy}
              onClick={() => {
                setEditor(null);
                setError('');
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="button primary small-button"
              disabled={busy || !editor.title.trim() || !editor.text.trim()}
            >
              {busy ? 'Saving…' : 'Save quick reply'}
            </button>
          </div>
        </form>
      ) : (
        <>
          {mode === 'manual' ? (
            <label className={styles.quickReplySearch}>
              <Search size={17} aria-hidden="true" />
              <input
                ref={search}
                type="search"
                aria-label="Search quick replies"
                placeholder="Search quick replies"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          ) : (
            <p className={styles.quickReplyHint}>
              Choose a match to replace the shortcut with a draft.
            </p>
          )}
          {!!visibleReplies.length && (
            <ul>{visibleReplies.map((reply) => replyItem(reply, true))}</ul>
          )}
          {!!visibleStarters.length && (
            <>
              <p className={styles.quickReplyHint}>Try a sample reply</p>
              <ul>{visibleStarters.map((reply) => replyItem(reply, false))}</ul>
            </>
          )}
          {!visibleReplies.length && !visibleStarters.length && (
            <p className={styles.quickReplyHint}>No matching quick replies.</p>
          )}
          <p className={styles.quickReplyHint}>
            Choosing a reply only fills the draft. These shortcuts stay in this workspace; they
            don’t sync to the WhatsApp Business phone app.
          </p>
        </>
      )}
    </section>
  );
}
