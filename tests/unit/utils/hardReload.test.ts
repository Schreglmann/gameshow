import { describe, it, expect, beforeEach } from 'vitest';
import { consumeHardReload, resetHardReloadForTests } from '@/utils/hardReload';

function clearCookie() {
  document.cookie = 'show-hard-reload=; Path=/; Max-Age=0';
  document.cookie = 'show-hard-reload=; Path=/show; Max-Age=0';
}

describe('consumeHardReload', () => {
  beforeEach(() => {
    clearCookie();
    resetHardReloadForTests();
  });

  it('is false without the cookie', () => {
    expect(consumeHardReload()).toBe(false);
  });

  it('reads the cookie once, deletes it and memoizes the answer', () => {
    // jsdom's page is at "/", so set the cookie on "/" (the server uses Path=/show).
    document.cookie = 'other=1; Path=/';
    document.cookie = 'show-hard-reload=1; Path=/';
    expect(consumeHardReload()).toBe(true);
    expect(consumeHardReload()).toBe(true);
    // The real deletion targets Path=/show; drop the "/" copy the test set.
    document.cookie = 'show-hard-reload=; Path=/; Max-Age=0';
    resetHardReloadForTests();
    expect(consumeHardReload()).toBe(false);
    expect(document.cookie).toContain('other=1');
    document.cookie = 'other=; Path=/; Max-Age=0';
  });
});
