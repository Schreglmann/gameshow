/**
 * Deck session id: the show deals new question orders whenever it changes.
 *
 * The admin's "Alle LocalStorage-Daten löschen" button resets it
 * (`POST /api/backend/deck-session/reset`); the server publishes it on the
 * cached `show-deck-session` WebSocket channel. Kept on the server, not in the
 * browser, because a show's localStorage can be full or blocked — then the
 * browser cannot record that it was cleared. See specs/crash-recovery.md.
 */

import { randomUUID } from 'crypto';
import { readFileSync, renameSync, writeFileSync } from 'fs';

/** Reads the persisted id, or null when the file is missing or malformed. */
export function loadDeckSession(file: string): string | null {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { id?: unknown };
    return typeof parsed.id === 'string' && parsed.id !== '' ? parsed.id : null;
  } catch {
    return null;
  }
}

/** Writes the id atomically (tmp + rename). Never throws. */
export function saveDeckSession(file: string, id: string): void {
  try {
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify({ id }) + '\n');
    renameSync(tmp, file);
  } catch (e) {
    console.warn('[deck-session] could not persist:', (e as Error).message);
  }
}

/** The persisted id, or a new one (saved) when there is none. */
export function ensureDeckSession(file: string): string {
  const existing = loadDeckSession(file);
  if (existing) return existing;
  const id = randomUUID();
  saveDeckSession(file, id);
  return id;
}

/** Makes, saves and returns a new id. */
export function resetDeckSession(file: string): string {
  const id = randomUUID();
  saveDeckSession(file, id);
  return id;
}
