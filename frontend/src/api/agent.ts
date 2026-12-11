// Agent API — backed by the Antigravity Language Server (see ag/agentLS.ts).
// The public surface is identical to the upstream Manus frontend, so no
// component or page had to change; only this data layer is swapped.
export {
  createSession,
  getSession,
  getSessions,
  deleteSession,
  deleteAllSessions,
  stopSession,
  createVncSignedUrl,
  getVNCUrl,
  chatWithSession,
  viewShellSession,
  viewFile,
  getSessionFiles,
  clearUnreadMessageCount,
  shareSession,
  unshareSession,
  getSharedSession,
  getSharedSessionFiles,
  moveSessionProject,
} from './ag/agentLS';

import { getSessions } from './ag/agentLS';

/**
 * Upstream streams session list updates over SSE; on this build the list is
 * local-first, so we simply deliver once via the same envelope shape the
 * SSE consumers expect: onMessage receives `{event, data}`.
 */
export async function getSessionsSSE(
  callbacks?: { onMessage?: (event: { event: string; data: any }) => void; onError?: (e: unknown) => void; onOpen?: () => void; onClose?: () => void },
): Promise<() => void> {
  callbacks?.onOpen?.();
  try {
    const data = await getSessions();
    callbacks?.onMessage?.({ event: 'sessions', data });
  } catch (e) {
    callbacks?.onError?.(e);
  }
  callbacks?.onClose?.();
  return () => { /* no live stream */ };
}
