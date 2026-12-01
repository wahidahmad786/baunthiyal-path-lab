import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMobileAuthClient } from '../lib/client-auth';

test('durable Firebase sign-in is limited to mobile browsers, including the Android app', () => {
  assert.equal(
    isMobileAuthClient({
      userAgent:
        'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36',
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
    }),
    true,
  );
  assert.equal(
    isMobileAuthClient({
      userAgent: 'Mozilla/5.0 (iPhone)',
      platform: 'iPhone',
      maxTouchPoints: 5,
    }),
    true,
  );
  // Safari on iPad can identify as macOS when requesting a desktop page.
  const macBrowser = { userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel' };
  assert.equal(isMobileAuthClient({ ...macBrowser, maxTouchPoints: 5 }), true);
  assert.equal(isMobileAuthClient({ ...macBrowser, maxTouchPoints: 0 }), false);
  assert.equal(
    isMobileAuthClient({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131',
      platform: 'Win32',
      maxTouchPoints: 10,
    }),
    false,
  );
});
