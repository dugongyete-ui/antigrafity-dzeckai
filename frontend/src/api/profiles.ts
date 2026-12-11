// Agent-profile API — local build: single default profile, keep signatures.

export interface AgentProfile {
  profile_id: string;
  name: string;
  description?: string | null;
  emoji?: string | null;
  instruction: string;
  is_builtin: boolean;
}

export async function getAgentProfiles(): Promise<AgentProfile[]> {
  return [];
}

export async function createAgentProfile(request: {
  name: string;
  description?: string | null;
  emoji?: string | null;
  instruction: string;
}): Promise<{ profile_id: string }> {
  return { profile_id: `local-${request.name}` };
}

export async function deleteAgentProfile(_profileId: string): Promise<void> {
  return;
}

/** Public gallery of shared sessions (community). */
export interface CommunitySession {
  session_id: string;
  title: string | null;
  latest_message?: string | null;
  latest_message_at?: number | null;
}

export async function getCommunitySessions(_limit = 50): Promise<CommunitySession[]> {
  return [];
}

/** Fork a session — not applicable locally. */
export async function forkSession(
  sessionId: string
): Promise<{ session_id: string; title: string | null }> {
  return { session_id: sessionId, title: null };
}
