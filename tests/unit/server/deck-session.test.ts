import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { ensureDeckSession, loadDeckSession, resetDeckSession, saveDeckSession } from '../../../server/deck-session.js';

// `.show-deck-session.json`: the show deals new question orders whenever this id
// changes. See specs/crash-recovery.md.
describe('deck session sidecar', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'deck-session-'));
    file = path.join(dir, '.show-deck-session.json');
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('creates an id once and keeps it across restarts', () => {
    const first = ensureDeckSession(file);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(ensureDeckSession(file)).toBe(first);
    expect(readFileSync(file, 'utf8').endsWith('\n')).toBe(true);
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });

  it('a reset makes and saves a new id', () => {
    const first = ensureDeckSession(file);
    const next = resetDeckSession(file);
    expect(next).not.toBe(first);
    expect(loadDeckSession(file)).toBe(next);
  });

  it('treats a missing or malformed file as no id', () => {
    expect(loadDeckSession(file)).toBeNull();
    writeFileSync(file, '{not json');
    expect(loadDeckSession(file)).toBeNull();
    writeFileSync(file, JSON.stringify({ id: '' }));
    expect(loadDeckSession(file)).toBeNull();
    expect(ensureDeckSession(file)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('never throws when the folder is not writable', () => {
    expect(() => saveDeckSession(path.join(dir, 'missing', 'x.json'), 'id')).not.toThrow();
  });
});
