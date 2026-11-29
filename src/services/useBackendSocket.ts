/**
 * Singleton WebSocket connection to the backend push server.
 *
 * Usage in React components:
 *   useWsChannel<SystemStatusResponse>('system-status', (data) => { ... });
 *
 * The connection is lazily created when the first listener subscribes
 * and closed when the last listener unsubscribes.
 * Auto-reconnects with exponential backoff on disconnect.
 */

import { useEffect, useRef, useSyncExternalStore } from 'react';

type WsChannel =
  | 'yt-download-status'
  | 'audio-cover-status'
  | 'system-status'
  | 'asset-storage'
  | 'asset-duration'
  | 'assets-changed'
  | 'caches-cleared'
  | 'cache-started'
  | 'cache-ready'
  | 'gamemaster-answer'
  | 'gamemaster-controls'
  | 'gamemaster-command'
  | 'gamemaster-team-state-v3'
  | 'gamemaster-question-tally'
  | 'music-state'
  | 'music-command'
  | 'show-presence'
  | 'show-reemit-request'
  | 'gm-presence'
  | 'show-hold'
  | 'show-controls-hidden'
  | 'show-deck-session'
  | 'content-changed';

type Listener = (data: unknown) => void;
type OpenListener = () => void;

// Module-level singleton state
const listeners = new Map<WsChannel, Set<Listener>>();
const openListeners = new Set<OpenListener>();
// Client-side cache: last message per channel. Late subscribers replay from this
// immediately — without it, a listener that mounts after the WS has already
// delivered the server's initial-state burst would miss it entirely.
const lastByChannel = new Map<WsChannel, unknown>();
// Fire-and-forget channels: commands/requests that must not be cached or replayed.
// Replaying would re-fire the last command on every remount — e.g. BaseGameWrapper
// re-subscribing when navigating to the next game would re-trigger the previous
// `award-team1`, cascading through remaining games until summary. Mirrors the
// server's CACHED_CHANNELS exclusion (see server/ws.ts).
const EPHEMERAL_CHANNELS: ReadonlySet<WsChannel> = new Set<WsChannel>([
  'gamemaster-command',
  // GM → show music commands: replaying the last one on a listener remount
  // would re-fire e.g. a stale skip/volume — same rationale as gamemaster-command.
  'music-command',
  'show-reemit-request',
  // A one-shot "re-fetch your data" event. Caching/replaying it would re-fire a
  // spurious re-fetch every time a listener (e.g. GameScreen) remounts on
  // navigation. New clients fetch fresh on mount, so there's nothing to replay.
  'content-changed',
]);
let ws: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelay = 1000;
const MAX_RECONNECT_DELAY = 10000;
// Deferred close — lets React StrictMode's subscribe → cleanup → subscribe cycle complete
// without tearing down the (still-CONNECTING) WebSocket. Without this we'd log
// "WebSocket is closed before the connection is established" on every mount in dev.
let closeTimer: ReturnType<typeof setTimeout> | null = null;
const CLOSE_GRACE_MS = 100;

// Whether the socket is currently open. Drives the offline indicators on the
// show and gamemaster screens. See specs/crash-recovery.md.
let connected = false;
const connectionListeners = new Set<() => void>();

// Operator commands that could not be sent because the socket was down. They
// are deliberately never queued (a stale "next" replayed later would jump the
// show), so the gamemaster banner says "Befehl nicht gesendet" instead.
const NOTIFY_ON_DROP: ReadonlySet<WsChannel> = new Set<WsChannel>([
  'gamemaster-command',
  'music-command',
  'show-hold',
  'show-controls-hidden',
]);
let droppedSends = 0;

function noteDroppedSend(): void {
  droppedSends += 1;
  for (const fn of connectionListeners) {
    try { fn(); } catch { /* ignore */ }
  }
}

function setConnected(value: boolean): void {
  if (connected === value) return;
  connected = value;
  for (const fn of connectionListeners) {
    try { fn(); } catch { /* one listener's failure must not break the rest */ }
  }
}

function getWsUrl(): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}/api/ws`;
}

function totalListenerCount(): number {
  let n = 0;
  for (const set of listeners.values()) n += set.size;
  return n;
}

// Anyone subscribed to the socket in any form keeps it alive.
function anySubscribers(): boolean {
  return totalListenerCount() > 0 || openListeners.size > 0;
}

function connect(): void {
  if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;
  // Skip in test environments (no real server to connect to)
  if (typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: { MODE?: string } }).env?.MODE === 'test') return;

  ws = new WebSocket(getWsUrl());

  ws.onopen = () => {
    reconnectDelay = 1000; // reset backoff on successful connect
    setConnected(true);
    for (const fn of openListeners) {
      try { fn(); } catch { /* one listener's failure must not break the rest */ }
    }
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data as string) as { channel: WsChannel; data: unknown };
      if (!EPHEMERAL_CHANNELS.has(msg.channel)) lastByChannel.set(msg.channel, msg.data);
      const channelListeners = listeners.get(msg.channel);
      if (channelListeners) {
        for (const fn of channelListeners) fn(msg.data);
      }
    } catch { /* ignore malformed messages */ }
  };

  ws.onclose = () => {
    ws = null;
    setConnected(false);
    scheduleReconnect();
  };

  ws.onerror = () => {
    // onclose will fire after onerror, which handles reconnection
  };
}

function scheduleReconnect(): void {
  if (reconnectTimer) return;
  if (!anySubscribers()) return; // no listeners — don't reconnect
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (anySubscribers()) connect();
  }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
}

function subscribe(channel: WsChannel, fn: Listener): void {
  // A pending close from a prior unsubscribe is cancelled — the WS stays alive.
  if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
  let set = listeners.get(channel);
  if (!set) {
    set = new Set();
    listeners.set(channel, set);
  }
  const wasEmpty = !anySubscribers();
  set.add(fn);
  // Replay last cached value immediately so a listener that mounted after the
  // server's initial-state burst still sees the current state. Skipped for
  // ephemeral channels — see EPHEMERAL_CHANNELS.
  if (!EPHEMERAL_CHANNELS.has(channel) && lastByChannel.has(channel)) {
    try { fn(lastByChannel.get(channel)); } catch { /* listener errors must not break subscribe */ }
  }
  if (wasEmpty) connect();
}

function unsubscribe(channel: WsChannel, fn: Listener): void {
  const set = listeners.get(channel);
  if (!set) return;
  set.delete(fn);
  if (set.size === 0) listeners.delete(channel);
  scheduleDeferredClose();
}

function subscribeOpen(fn: OpenListener): void {
  if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
  const wasEmpty = !anySubscribers();
  openListeners.add(fn);
  if (wasEmpty) connect();
}

function unsubscribeOpen(fn: OpenListener): void {
  openListeners.delete(fn);
  scheduleDeferredClose();
}

function scheduleDeferredClose(): void {
  // Defer the close so StrictMode's synchronous re-subscribe can cancel it.
  if (!anySubscribers() && !closeTimer) {
    closeTimer = setTimeout(() => {
      closeTimer = null;
      if (anySubscribers()) return; // a listener re-subscribed in the meantime
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      if (ws) { ws.close(); ws = null; }
      setConnected(false);
    }, CLOSE_GRACE_MS);
  }
}

/**
 * Send a message on a channel to the server. Server validates and
 * re-broadcasts to all OTHER connected clients. Drops if socket is
 * not OPEN — relies on `onWsOpen` + caller's state-emit-on-reconnect
 * pattern for recovery.
 *
 * Returns whether the payload actually went out. Callers that dedup on
 * "what we last sent" MUST check it: recording a dropped payload as sent
 * leaves the peers on the previous value with nothing to retry.
 */
export function sendWs(channel: WsChannel, data: unknown): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    if (NOTIFY_ON_DROP.has(channel)) noteDroppedSend();
    return false;
  }
  try {
    ws.send(JSON.stringify({ channel, data }));
    return true;
  } catch {
    if (NOTIFY_ON_DROP.has(channel)) noteDroppedSend();
    return false;
  }
}

/**
 * Send a meta control message on the socket (not a channel re-broadcast).
 * Used for show-presence registration / claim, gamemaster registration, and
 * the GM-initiated re-emit request (asks the active show to re-broadcast its
 * current answer/controls so a stale/desynced GM card can recover).
 *
 * `extra` is merged into the envelope — e.g. `show-register` / `show-claim`
 * carry `{ id }`, the show tab's stable per-tab identity.
 */
export function sendWsControl(
  type: 'show-register' | 'show-claim' | 'gm-register' | 'gm-request-reemit',
  extra?: Record<string, unknown>,
): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify({ type, ...extra }));
  } catch { /* drop */ }
}

/**
 * Register a callback fired each time the WS connection opens
 * (initial connect and every reconnect). Used by writers to re-seed
 * server-side last-value cache after server restart.
 */
export function onWsOpen(fn: OpenListener): () => void {
  subscribeOpen(fn);
  return () => unsubscribeOpen(fn);
}

/**
 * Test helper: synthesize a message on the given channel. Calls all
 * subscribed listeners with the provided data as if the server had
 * pushed it. Only intended for use from vitest — the WS singleton
 * otherwise short-circuits in `MODE === 'test'` and would never deliver.
 */
export function __emitChannelForTests(channel: WsChannel, data: unknown): void {
  lastByChannel.set(channel, data);
  const channelListeners = listeners.get(channel);
  if (!channelListeners) return;
  for (const fn of channelListeners) fn(data);
}

/**
 * Test helper: synthesize a WS (re)connect by firing every `useWsOpen`
 * listener, as if `ws.onopen` had run. Intended for vitest only.
 */
export function __emitOpenForTests(): void {
  for (const fn of openListeners) {
    try { fn(); } catch { /* one listener's failure must not break the rest */ }
  }
}

/** Test helper: simulate the socket opening or dropping, for the offline indicators. */
export function __setConnectedForTests(value: boolean): void {
  setConnected(value);
}

/** Test helper: clear the client-side last-value cache between tests. */
export function __clearWsCacheForTests(): void {
  lastByChannel.clear();
}

/**
 * React hook: subscribe to a WebSocket channel.
 * The handler is called each time the server pushes data on that channel.
 */
export function useWsChannel<T>(channel: WsChannel, handler: (data: T) => void): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const fn: Listener = (data) => handlerRef.current(data as T);
    subscribe(channel, fn);
    return () => unsubscribe(channel, fn);
  }, [channel]);
}

function subscribeConnection(fn: () => void): () => void {
  connectionListeners.add(fn);
  return () => { connectionListeners.delete(fn); };
}

/**
 * React hook: whether the backend WebSocket is currently open. `false` before
 * the first connect and while the server is unreachable.
 *
 * Only reflects the socket that other subscribers keep alive — mount it next to
 * a `useWsChannel` / `useWsOpen` user (every PWA screen has several).
 */
export function useWsConnected(): boolean {
  return useSyncExternalStore(subscribeConnection, () => connected, () => connected);
}

/**
 * React hook: how many operator commands (`gamemaster-command`, `music-command`,
 * `show-hold`) were dropped because the socket was not open. Only the change
 * matters — the gamemaster banner flashes "Befehl nicht gesendet" on each bump.
 */
export function useDroppedSendCount(): number {
  return useSyncExternalStore(subscribeConnection, () => droppedSends, () => droppedSends);
}

/**
 * React hook: subscribe to the WS `onopen` event.
 * Handler fires on initial connect and every reconnect.
 */
export function useWsOpen(handler: () => void): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const fn: OpenListener = () => handlerRef.current();
    subscribeOpen(fn);
    return () => unsubscribeOpen(fn);
  }, []);
}
