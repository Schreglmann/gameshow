import { describe, it, expect } from 'vitest';
import { hardReloadCookieHeader, isHardReloadNavigation, isShowPath } from '../../../server/hard-reload';

describe('isHardReloadNavigation', () => {
  it('detects a Chrome/Firefox hard reload', () => {
    expect(isHardReloadNavigation('GET', { 'cache-control': 'no-cache', pragma: 'no-cache', 'sec-fetch-mode': 'navigate' })).toBe(true);
    expect(isHardReloadNavigation('GET', { pragma: 'no-cache' })).toBe(true);
    expect(isHardReloadNavigation('GET', { 'cache-control': 'no-cache' })).toBe(true);
  });

  it('ignores a normal reload, a plain navigation and non-navigations', () => {
    expect(isHardReloadNavigation('GET', { 'cache-control': 'max-age=0', 'sec-fetch-mode': 'navigate' })).toBe(false);
    expect(isHardReloadNavigation('GET', { 'sec-fetch-mode': 'navigate' })).toBe(false);
    expect(isHardReloadNavigation('GET', { 'cache-control': 'no-cache', 'sec-fetch-mode': 'cors' })).toBe(false);
    expect(isHardReloadNavigation('POST', { 'cache-control': 'no-cache' })).toBe(false);
    expect(isHardReloadNavigation('GET', { 'cache-control': 'no-cache-ish' })).toBe(false);
  });
});

describe('isShowPath / hardReloadCookieHeader', () => {
  it('matches only the show scope', () => {
    expect(isShowPath('/show')).toBe(true);
    expect(isShowPath('/show/game')).toBe(true);
    expect(isShowPath('/showcase')).toBe(false);
    expect(isShowPath('/admin/')).toBe(false);
  });

  it('scopes the cookie to /show and keeps it short-lived', () => {
    expect(hardReloadCookieHeader()).toBe('show-hard-reload=1; Path=/show; Max-Age=30; SameSite=Lax');
  });
});
