export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NODE_ENV !== 'production') return;
  const { accountEnvironment } = await import('./lib/server/account-environment');
  if (process.env.META_EMBEDDED_SIGNUP_ENABLED === 'true') {
    try {
      const { embeddedSetupMissing } = await import('./lib/embedded-signup-api');
      const missing = embeddedSetupMissing(accountEnvironment(true));
      // Runtime logs only. Never print configuration values or credentials.
      console.info(
        '[WhatsApp Quick Connect] ' +
          (missing.length ? 'Check: ' + missing.join(', ') : 'Server settings ready'),
      );
    } catch {
      console.warn('[WhatsApp Quick Connect] Unable to read server configuration.');
    }
  }
  const { restorePersonalSessions } = await import('./lib/personal-whatsapp');
  // A delayed pass lets the previous container release its 60-second ownership leases.
  const restore = () => {
    void restorePersonalSessions(accountEnvironment(true)).catch(() => {});
  };
  const first = setTimeout(restore, 65000);
  first.unref();
  const interval = setInterval(restore, 180000);
  interval.unref();
}
