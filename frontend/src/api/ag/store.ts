/**
 * Session registry bridging Manus session ids and Antigravity cascade ids.
 *
 * A "session" in this UI is one cascade (conversation) on the language
 * server. We persist:
 *   - the id mapping (they are the same string: we generate one UUID and use
 *     it for both, since the LS treats cascade ids as opaque strings)
 *   - title, status and a replayable event log per session so the chat page
 *     can restore instantly after process death without rehydrating from the
 *     trajectory (which we also support, see agentLS.ts).
 */

const REGISTRY_KEY = 'ag_sessions_registry_v1';
const EVENTS_KEY = 'ag_session_events_v1';

export interface SessionRecord {
  id: string;                // manus session id == cascade id
  title: string;
  status: 'IDLE' | 'RUNNING' | 'PENDING' | 'IN_QUEUE' | 'ERROR';
  created_at: number;
  updated_at: number;
  unread_message_count?: number;
  is_shared?: boolean;
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

export function loadRegistry(): Record<string, SessionRecord> {
  return safeParse(localStorage.getItem(REGISTRY_KEY), {} as Record<string, SessionRecord>);
}

export function saveRegistry(reg: Record<string, SessionRecord>): void {
  try { localStorage.setItem(REGISTRY_KEY, JSON.stringify(reg)); } catch { /* quota */ }
}

export function upsertSession(rec: Partial<SessionRecord> & { id: string }): SessionRecord {
  const reg = loadRegistry();
  const prev = reg[rec.id];
  const now = Math.floor(Date.now() / 1000);
  const next: SessionRecord = {
    id: rec.id,
    title: rec.title ?? prev?.title ?? '',
    status: rec.status ?? prev?.status ?? 'IDLE',
    created_at: prev?.created_at ?? rec.created_at ?? now,
    updated_at: now,
    unread_message_count: rec.unread_message_count ?? prev?.unread_message_count ?? 0,
    is_shared: rec.is_shared ?? prev?.is_shared ?? false,
  };
  reg[rec.id] = next;
  saveRegistry(reg);
  return next;
}

export function removeSession(id: string): void {
  const reg = loadRegistry();
  delete reg[id];
  saveRegistry(reg);
  const all = loadEvents();
  delete all[id];
  saveEvents(all);
}

export function clearAllSessions(): void {
  saveRegistry({});
  saveEvents({});
}

export function listSessions(): SessionRecord[] {
  return Object.values(loadRegistry()).sort((a, b) => b.updated_at - a.updated_at);
}

export function getSessionRecord(id: string): SessionRecord | null {
  return loadRegistry()[id] ?? null;
}

// ── event log (for session restore) ────────────────────────────────────────

export function loadEvents(): Record<string, any[]> {
  return safeParse(localStorage.getItem(EVENTS_KEY), {} as Record<string, any[]>);
}

export function saveEvents(all: Record<string, any[]>): void {
  try { localStorage.setItem(EVENTS_KEY, JSON.stringify(all)); } catch { /* quota */ }
}

export function appendEvents(sessionId: string, events: any[]): void {
  if (!events.length) return;
  const all = loadEvents();
  const list = all[sessionId] ?? [];
  for (const ev of events) list.push(ev);
  // Keep the log bounded: newest 400 events per session.
  all[sessionId] = list.slice(-400);
  saveEvents(all);
}

export function getEvents(sessionId: string): any[] {
  return loadEvents()[sessionId] ?? [];
}
