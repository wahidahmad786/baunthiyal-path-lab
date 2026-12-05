'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { onIdTokenChanged } from 'firebase/auth';
import { ArrowRight, LoaderCircle, MessageCircle } from 'lucide-react';
import WhatsAppConnect from '@/components/whatsapp-connect';
import { LegalLinks } from '@/components/legal-links';
import { Notice } from '@/components/ui';
import { clientAuthConfigured, labClientAuth } from '@/lib/client-auth';
import { metaTestSender } from '@/lib/chat-reply-state';
import type { ConnectionSummary } from '@/lib/whatsapp-connection';

const login = '/login?returnTo=%2Fconnect-whatsapp';
type Workspace =
  | { phase: 'loading' | 'signed-out' | 'qr' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; uid: string; connection: ConnectionSummary | null };

export default function ConnectWhatsAppPage() {
  const [workspace, setWorkspace] = useState<Workspace>({ phase: 'loading' });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!clientAuthConfigured) {
      setWorkspace({ phase: 'error', message: 'Google sign-in is not available right now.' });
      return;
    }
    let version = 0;
    const unsubscribe = onIdTokenChanged(labClientAuth(), async (user) => {
      const current = ++version;
      if (!user) {
        setWorkspace({ phase: 'signed-out' });
        return;
      }
      setWorkspace({ phase: 'loading' });
      try {
        const response = await fetch('/api/whatsapp/integration', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        });
        if (current !== version) return;
        const body = await response.json();
        if (current !== version) return;
        if (response.status === 409 && body.code === 'WHATSAPP_PROVIDER_LOCKED') {
          setWorkspace({ phase: 'qr' });
          return;
        }
        if (!response.ok) throw new Error('Could not check your workspace. Please try again.');
        setWorkspace({ phase: 'ready', uid: user.uid, connection: body.connection || null });
      } catch (error) {
        if (current === version)
          setWorkspace({
            phase: 'error',
            message: error instanceof Error ? error.message : 'Could not open your workspace.',
          });
      }
    });
    return () => {
      version++;
      unsubscribe();
    };
  }, [retry]);

  const connected = workspace.phase === 'ready' && workspace.connection?.verifiedAt;

  return (
    <main className="public-shell guided-whatsapp">
      <Link href="/" className="public-brand">
        <img src="/logo.svg" alt="" width={47} height={47} />
        <div>
          <strong>Baunthiyal Path Lab</strong>
          <span>WhatsApp CRM</span>
        </div>
      </Link>
      <div className="public-card guided-whatsapp-card">
        <span className="login-icon">
          <MessageCircle size={24} />
        </span>
        <h1>Connect your WhatsApp Business</h1>
        <p>Use your own business number to receive messages in your workspace.</p>
        {workspace.phase === 'signed-out' && (
          <>
            <ol>
              <li>Sign in with Google.</li>
              <li>
                Sign in to Meta with your business account, then select and verify your WhatsApp
                number.
              </li>
              <li>Open your inbox after the number is connected.</li>
            </ol>
            <Link className="button primary" href={login}>
              Continue to Google sign-in <ArrowRight size={17} />
            </Link>
          </>
        )}
        {workspace.phase === 'loading' && (
          <p role="status">
            <LoaderCircle className="spin" size={18} /> Checking your workspace…
          </p>
        )}
        {workspace.phase === 'error' && (
          <>
            <Notice error>{workspace.message}</Notice>
            <button className="button secondary" onClick={() => setRetry((value) => value + 1)}>
              Try again
            </button>
          </>
        )}
        {workspace.phase === 'qr' && (
          <>
            <Notice>
              Your workspace already uses a linked QR device. To switch to Meta, first disconnect it
              in WhatsApp Integration.
            </Notice>
            <Link href="/?section=whatsapp" className="button primary">
              Open WhatsApp Integration
            </Link>
          </>
        )}
        {workspace.phase === 'ready' && (
          <>
            {connected && (
              <div className="guided-whatsapp-connected">
                <Notice>
                  {metaTestSender(workspace.connection!.phone, workspace.connection!.verifiedName)
                    ? 'A Meta test number is connected. Choose Reconnect WhatsApp only if you want to set up your own eligible business number.'
                    : 'Your number is connected. Open the Inbox to check for a new message.'}
                </Notice>
                <Link href="/?section=inbox" className="button primary">
                  Open WhatsApp Inbox <ArrowRight size={17} />
                </Link>
              </div>
            )}
            <WhatsAppConnect
              key={workspace.uid}
              saved={workspace.connection}
              guided
              onDisconnected={() => {
                setWorkspace((current) =>
                  current.phase === 'ready' && current.uid === workspace.uid
                    ? { ...current, connection: null }
                    : current,
                );
              }}
              onConnected={(connection) => {
                setWorkspace((current) =>
                  current.phase === 'ready' && current.uid === workspace.uid
                    ? { ...current, connection }
                    : current,
                );
              }}
            />
          </>
        )}
      </div>
      <LegalLinks />
    </main>
  );
}
