/**
 * Agent API implementation on top of the Antigravity Language Server.
 *
 * Same public surface as the upstream Manus frontend's api/agent.ts, so all
 * pages/components stay untouched. Sessions are cascades on the LS; chat
 * streams come from StreamAgentStateUpdates and are translated into the
 * original Manus SSE event vocabulary (tool/step/message/title/done/...)
 * preserving the stock tool views.
 */
import {
  CreateSessionResponse,
  GetSessionResponse,
  ListSessionResponse,
  ListSessionItem,
  ShellViewResponse,
  FileViewResponse,
  ShareSessionResponse,
  SessionStatus,
} from '../../types/response';
import type { FileInfo } from '../file';
import { lsUnary, lsStream, StreamHandle, LsError } from './ls';
import {
  stepToToolEvent,
  stepToStepEvent,
  mapStepStatus,
  ManusSSEEvent,
} from './mapping';
import {
  SessionRecord,
  upsertSession,
  removeSession,
  clearAllSessions,
  listSessions,
  getSessionRecord,
  appendEvents,
  getEvents,
} from './store';
import { wrapFirstUserMessage, markInstructionsSent } from './systemPrompt';

// ── helpers ────────────────────────────────────────────────────────────────

function uuid(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch { /* fall through */ }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

function titleFromText(text: string): string {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  if (!t) return 'New task';
  return t.length > 48 ? t.slice(0, 48) + '…' : t;
}

function lsStatusToSession(status: any): SessionStatus {
  const s = typeof status === 'string' ? status : status?.status ?? status;
  switch (s) {
    case 'CASCADE_RUN_STATUS_RUNNING':
    case 'CASCADE_RUN_STATUS_BUSY': return SessionStatus.RUNNING;
    case 'CASCADE_RUN_STATUS_CANCELING': return SessionStatus.CANCELLED;
    case 'CASCADE_RUN_STATUS_IDLE':
    default: return SessionStatus.COMPLETED;
  }
}

function sessionRecToItem(rec: SessionRecord): ListSessionItem {
  return {
    session_id: rec.id,
    title: rec.title || null,
    latest_message: rec.title || null,
    latest_message_at: rec.updated_at,
    status: (rec.status as unknown as SessionStatus) ?? SessionStatus.COMPLETED,
    unread_message_count: rec.unread_message_count ?? 0,
    is_shared: rec.is_shared ?? false,
    project_id: null,
  };
}

/** Minimal LS metadata block — mirrors the stock client's Metadata message
 * (exa.codeium_common_pb.Metadata). Only used by RPCs that need one. */
function lsMetadata(): Record<string, any> {
  return {
    ideName: 'antigravity-mobile',
    ideVersion: '2.15.1',
    extensionName: 'antigravity',
    extensionVersion: '2.15.1',
    os: 'android',
    locale: navigator.language || 'en',
    sessionId: uuid(),
    productName: 'antigravity',
    environmentType: 'STANDALONE',
  };
}

// ── cascade registration (mirrors the stock client's StartCascade flow) ─────

const CASCADE_STARTED_KEY_PREFIX = 'dzeck_cascade_started_';

function isCascadeStarted(sessionId: string): boolean {
  try { return !!localStorage.getItem(CASCADE_STARTED_KEY_PREFIX + sessionId); } catch { return false; }
}

function markCascadeStarted(sessionId: string): void {
  try { localStorage.setItem(CASCADE_STARTED_KEY_PREFIX + sessionId, '1'); } catch { /* non-fatal */ }
}

/**
 * Register a conversation with the language server before its first message.
 *
 * The stock mobile client generates cascadeIds locally and calls StartCascade
 * (source = CORTEX_TRAJECTORY_SOURCE_CASCADE_CLIENT) before the first
 * SendUserCascadeMessage; the server rejects messages for cascades it has
 * never registered ("conversation %q not found"). The response may echo a
 * server-side cascadeId, but the stock flow keeps using the client-generated
 * id for the subsequent message send, so we do the same.
 */
async function ensureCascadeStarted(sessionId: string): Promise<void> {
  if (isCascadeStarted(sessionId)) return;
  await lsUnary('StartCascade', {
    cascadeId: sessionId,
    source: 'CORTEX_TRAJECTORY_SOURCE_CASCADE_CLIENT',
    workspaceUris: [],
    overrideWorkspaceUris: [],
  });
  markCascadeStarted(sessionId);
}

// ── step pump state ────────────────────────────────────────────────────────

interface PumpState {
  callingEmitted: Set<string>;
  stepEmitted: Set<string>;
  finalEmitted: Set<string>;
  agentMessages: Map<string, string>;
  lastFinishText: string | null;
  askedQuestion: boolean;
  sessionId: string;
}

function stepIdentity(step: any, index: number): string {
  return step?.metadata?.toolCall?.id
    || step?.metadata?.executionId
    || `idx-${index}`;
}

function emitEvent(
  state: PumpState,
  ev: ManusSSEEvent,
  sink: (e: ManusSSEEvent) => void,
): void {
  // Persist for session restore, then deliver.
  const payload = {
    event: ev.event,
    data: { ...ev.data, event_id: ev.data?.event_id ?? uuid(), timestamp: ev.data?.timestamp ?? nowSec() },
  };
  sink(payload as ManusSSEEvent);
  appendEvents(state.sessionId, [payload]);
}

function processStepsUpdate(
  state: PumpState,
  stepsUpdate: any,
  sink: (e: ManusSSEEvent) => void,
): void {
  const indices: number[] = stepsUpdate?.indices ?? [];
  const steps: any[] = stepsUpdate?.steps ?? [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const index = indices.length > i ? indices[i] : i;
    const id = stepIdentity(step, index);
    const st = mapStepStatus(step.status);
    const type = String(step.type ?? '');

    // 1) step timeline entry (first sight)
    if (!state.stepEmitted.has(id)) {
      state.stepEmitted.add(id);
      if (type === 'CORTEX_STEP_TYPE_FINISH') {
        // Finish steps become the final assistant message below.
        state.lastFinishText = step.finish?.outputString ?? state.lastFinishText;
        continue;
      }
      if (st === 'pending' || st === 'running') {
        emitEvent(state, { event: 'step', data: stepToStepEvent(step, st, id) }, sink);
      }
    }

    if (type === 'CORTEX_STEP_TYPE_FINISH') {
      state.lastFinishText = step.finish?.outputString ?? state.lastFinishText;
      continue;
    }

    // 2) tool pill: calling → called
    const toolData = stepToToolEvent(step, 'calling');
    if (toolData.name === 'message') {
      // message_notify_user / ask_user — narration text, no tool pill
      if (toolData.args?.text) {
        emitEvent(state, { event: 'tool', data: { ...toolData, status: 'calling' } }, sink);
      }
      if (toolData.function === 'message_ask_user') state.askedQuestion = true;
      continue;
    }
    if (!state.callingEmitted.has(id)) {
      state.callingEmitted.add(id);
      emitEvent(state, { event: 'tool', data: toolData }, sink);
    }
    if (st === 'completed' || st === 'failed') {
      const called = stepToToolEvent(step, 'called');
      called.tool_call_id = toolData.tool_call_id;
      emitEvent(state, { event: 'tool', data: called }, sink);
      emitEvent(state, { event: 'step', data: stepToStepEvent(step, st, id) }, sink);
      if (st === 'failed') {
        const errText = step.error?.userErrorMessage || step.error?.shortError || step.error?.fullError;
        if (errText) {
          emitEvent(state, { event: 'error', data: { error: errText } }, sink);
        }
      }
    }
  }
}

function processAgentMessages(
  state: PumpState,
  pending: any,
  sink: (e: ManusSSEEvent) => void,
): void {
  const msgs: any[] = pending?.pendingAgentMessages ?? [];
  for (const m of msgs) {
    if (m?.hideFromUser) continue;
    const mid = m?.id || 'msg';
    const content = m?.content ?? '';
    if (content && content !== state.agentMessages.get(mid)) {
      state.agentMessages.set(mid, content);
      emitEvent(state, {
        event: 'message_chunk',
        data: { content, role: 'assistant', done: false },
      }, sink);
    }
  }
}

function processAgentStateUpdate(
  state: PumpState,
  update: any,
  sink: (e: ManusSSEEvent) => void,
): void {
  if (!update) return;
  const main = update.mainTrajectoryUpdate ?? update.main_trajectory_update;
  if (main?.stepsUpdate ?? main?.steps_update) {
    processStepsUpdate(state, main.stepsUpdate ?? main.steps_update, sink);
  }
  const pending = update.pendingAgentMessagesUpdate ?? update.pending_agent_messages_update;
  if (pending) processAgentMessages(state, pending, sink);

  const status = update.executableStatus ?? update.executable_status ?? update.status;
  if (update.fullyIdle === true
      || status === 'CASCADE_RUN_STATUS_IDLE') {
    finishTurn(state, sink, false);
  }
}

function finishTurn(
  state: PumpState,
  sink: (e: ManusSSEEvent) => void,
  cancelled: boolean,
): void {
  // Final assistant message replaces any streaming bubble.
  const finalText = state.lastFinishText
    ?? [...state.agentMessages.values()].slice(-1)[0]
    ?? '';
  if (finalText) {
    emitEvent(state, {
      event: 'message',
      data: {
        content: finalText,
        role: 'assistant',
        attachments: [],
        is_final: true,
        is_question: state.askedQuestion,
      },
    }, sink);
  } else if (!cancelled) {
    emitEvent(state, { event: 'done', data: {} }, sink);
    return;
  }
  emitEvent(state, {
    event: 'done',
    data: { cancelled },
  }, sink);
}

// ── public API (mirrors upstream api/agent.ts) ─────────────────────────────

export async function createSession(_agentProfileId?: string | null): Promise<CreateSessionResponse> {
  const id = uuid();
  upsertSession({ id, title: '', status: 'PENDING' });
  return { session_id: id };
}

export async function getSession(sessionId: string): Promise<GetSessionResponse> {
  const rec = getSessionRecord(sessionId);
  let events = getEvents(sessionId);
  if (!events.length) {
    events = await rehydrateEvents(sessionId);
    appendEvents(sessionId, events);
  }
  const status = rec?.status === 'RUNNING' ? SessionStatus.RUNNING : SessionStatus.COMPLETED;
  return {
    session_id: sessionId,
    title: rec?.title || null,
    status,
    events,
    is_shared: rec?.is_shared ?? false,
  };
}

export async function getSessions(): Promise<ListSessionResponse> {
  return { sessions: listSessions().map(sessionRecToItem) };
}

export async function deleteSession(sessionId: string): Promise<void> {
  try {
    await lsUnary('DeleteCascadeTrajectory', { cascadeId: sessionId });
  } catch (e) {
    console.warn('[ag] DeleteCascadeTrajectory failed (removing locally anyway)', e);
  }
  removeSession(sessionId);
}

export async function deleteAllSessions(): Promise<void> {
  for (const s of listSessions()) {
    await deleteSession(s.id);
  }
  clearAllSessions();
}

export async function stopSession(sessionId: string): Promise<void> {
  try {
    await lsUnary('CancelCascadeInvocation', { cascadeId: sessionId });
  } catch (e) {
    console.warn('[ag] CancelCascadeInvocation failed', e);
  }
  upsertSession({ id: sessionId, status: 'IDLE' });
}

export async function viewShellSession(_sessionId: string, shellSessionId: string): Promise<ShellViewResponse> {
  // Terminal output is already carried inside the shell tool events.
  return { output: '', session_id: shellSessionId, console: [] };
}

export async function viewFile(_sessionId: string, file: string): Promise<FileViewResponse> {
  try {
    const res: any = await lsUnary('ReadFile', { uri: `file://${file}`, workspaceUri: '' });
    return { content: res?.content ?? res?.text ?? '', file };
  } catch (e) {
    console.warn('[ag] ReadFile failed', e);
    return { content: '', file };
  }
}

export async function getSessionFiles(_sessionId: string): Promise<FileInfo[]> {
  // Workspace files: derived from tool activity is not persisted — return empty.
  return [];
}

export async function clearUnreadMessageCount(sessionId: string): Promise<void> {
  const rec = getSessionRecord(sessionId);
  if (rec) upsertSession({ id: sessionId, unread_message_count: 0 });
}

export async function shareSession(sessionId: string): Promise<ShareSessionResponse> {
  const rec = upsertSession({ id: sessionId, is_shared: true });
  return { session_id: sessionId, is_shared: true };
}

export async function unshareSession(sessionId: string): Promise<ShareSessionResponse> {
  upsertSession({ id: sessionId, is_shared: false });
  return { session_id: sessionId, is_shared: false };
}

export async function getSharedSession(_sessionId: string): Promise<GetSessionResponse> {
  throw new LsError('unimplemented', 'Shared sessions are not available in this build');
}

export async function getSharedSessionFiles(_sessionId: string): Promise<FileInfo[]> {
  return [];
}

export async function moveSessionProject(
  _sessionId: string,
  _projectId: string | null,
): Promise<{ session_id: string; project_id: string | null }> {
  return { session_id: _sessionId, project_id: _projectId };
}

// VNC take-over is not available on the Android build (no VNC server inside
// the app sandbox). Signatures preserved so the UI compiles unchanged.
export async function createVncSignedUrl(
  _sessionId: string,
  _expireMinutes: number = 15,
): Promise<{ signed_url: string; expires_in: number }> {
  return { signed_url: '', expires_in: 0 };
}

export async function getVNCUrl(_sessionId: string, _expireMinutes: number = 15): Promise<string> {
  return '';
}

/**
 * Chat with session — returns a cancel function, mirroring the upstream
 * SSE-based signature. When `message` is non-empty it is delivered to the LS
 * first; the live agent state stream is translated to Manus events.
 */
export async function chatWithSession(
  sessionId: string,
  message: string = '',
  _eventId?: string,
  _attachments?: Array<{ file_id: string; filename: string; content_type?: string; size?: number }>,
  callbacks?: {
    onOpen?: () => void;
    onMessage?: (e: { event: string; data: any }) => void;
    onClose?: () => void;
    onError?: (err: unknown) => void;
  },
): Promise<() => void> {
  const sink = (ev: ManusSSEEvent) => {
    try {
      callbacks?.onMessage?.(ev as unknown as { event: string; data: any });
    } catch (e) {
      console.error('[ag] onMessage handler error', e);
    }
  };

  callbacks?.onOpen?.();
  upsertSession({ id: sessionId, status: 'RUNNING' });

  if (message.trim()) {
    const rec = getSessionRecord(sessionId);
    if (!rec?.title) {
      upsertSession({ id: sessionId, title: titleFromText(message) });
    }
    try {
      // First real message of a session carries the Dzeck operating
      // instructions (persona/language/communication) ahead of the user text;
      // the flag is only set after the send succeeds so a failed send can
      // be retried with the wrapper still attached.
      const outgoing = wrapFirstUserMessage(sessionId, message);
      // Register the conversation with the core before the first message
      // (stock flow: StartCascade -> SendUserCascadeMessage). A failure here
      // is non-fatal: the conversation may already exist server-side.
      try {
        await ensureCascadeStarted(sessionId);
      } catch (e) {
        console.warn('[ag] StartCascade failed (continuing — conversation may already exist)', e);
      }
      // Request shape mirrors the stock mobile client exactly:
      // {cascadeId, items} — no metadata, no clientType (the only valid
      // ChatClientRequestStreamClientType values are UNSPECIFIED/IDE/BROWSER;
      // 'CLIENT_TYPE_STANDALONE' is an invalid enum and gets rejected).
      await lsUnary('SendUserCascadeMessage', {
        cascadeId: sessionId,
        items: [{ text: outgoing }],
      });
      markInstructionsSent(sessionId);
    } catch (e: any) {
      callbacks?.onError?.(e);
      upsertSession({ id: sessionId, status: 'ERROR' });
      return () => { /* nothing to cancel */ };
    }
  }

  const state: PumpState = {
    callingEmitted: new Set(),
    stepEmitted: new Set(),
    finalEmitted: new Set(),
    agentMessages: new Map(),
    lastFinishText: null,
    askedQuestion: false,
    sessionId,
  };

  // Agent state stream with the same resilience as the stock client: a
  // dropped connection (network blip, server hiccup) is retried a few
  // times instead of surfacing "connection lost". PumpState's dedupe sets
  // plus disableRehydration keep reconnects side-effect-free.
  const MAX_STREAM_RETRIES = 3;
  let streamRetries = 0;
  let cancelled = false;
  let activeHandle: StreamHandle | null = null;

  const startStream = (): StreamHandle => lsStream(
    'StreamAgentStateUpdates',
    {
      conversationId: sessionId,
      subscriberId: `manus-ui-${uuid()}`,
      trajectoryVerbosity: 'CLIENT_TRAJECTORY_VERBOSITY_PROD_UI',
      disableRehydration: true,
    },
    (msg: any) => {
      const update = msg?.update ?? msg;
      processAgentStateUpdate(state, update, sink);
    },
    (err) => {
      if (err) {
        if (!cancelled && streamRetries < MAX_STREAM_RETRIES) {
          streamRetries++;
          console.warn(`[ag] stream error (retry ${streamRetries}/${MAX_STREAM_RETRIES})`, err);
          setTimeout(() => {
            if (!cancelled) activeHandle = startStream();
          }, 1000);
          return;
        }
        console.warn('[ag] stream error (final)', err);
        upsertSession({ id: sessionId, status: 'ERROR' });
        callbacks?.onError?.(err);
      } else {
        upsertSession({ id: sessionId, status: 'IDLE' });
        callbacks?.onClose?.();
      }
    },
  );

  activeHandle = startStream();

  return () => {
    cancelled = true;
    activeHandle?.cancel();
  };
}

// ── rehydration from trajectory (restore after app restart) ────────────────

export async function rehydrateEvents(sessionId: string): Promise<ManusSSEEvent[]> {
  const events: ManusSSEEvent[] = [];
  const sink = (ev: ManusSSEEvent) => {
    events.push({
      event: ev.event,
      data: { ...ev.data, event_id: ev.data?.event_id ?? uuid(), timestamp: ev.data?.timestamp ?? nowSec() },
    } as ManusSSEEvent);
  };

  try {
    const res: any = await lsUnary('GetCascadeTrajectory', {
      cascadeId: sessionId,
      trajectoryVerbosity: 'CLIENT_TRAJECTORY_VERBOSITY_PROD_UI',
      disableRehydration: false,
    });
    const steps: any[] = res?.trajectory?.steps ?? [];
    const state: PumpState = {
      callingEmitted: new Set(),
      stepEmitted: new Set(),
      finalEmitted: new Set(),
      agentMessages: new Map(),
      lastFinishText: null,
      askedQuestion: false,
      sessionId,
    };
    processStepsUpdate(state, { indices: steps.map((_, i) => i), steps }, sink);
    const status = res?.status;
    if (status === 'CASCADE_RUN_STATUS_IDLE' || status === undefined) {
      finishTurn(state, sink, false);
    } else {
      upsertSession({ id: sessionId, status: 'RUNNING' });
    }
  } catch (e) {
    console.warn('[ag] rehydrate failed', e);
  }
  return events;
}
