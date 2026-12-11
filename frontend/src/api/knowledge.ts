// Knowledge API — local build: knowledge lives inside the agent's GEMINI.md
// seed file on the LS side; the UI keeps signatures and returns empty data.

export interface KnowledgeItem {
  knowledge_id: string;
  content: string;
  kind: 'user' | 'learning' | 'builtin';
  status: 'pending' | 'active' | 'rejected';
  source_session_id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ListKnowledgeResponse {
  items: KnowledgeItem[];
}

export async function getKnowledge(): Promise<ListKnowledgeResponse> {
  return { items: [] };
}

export async function addKnowledge(_content: string): Promise<{ knowledge_id: string }> {
  return { knowledge_id: 'local' };
}

export async function setKnowledgeStatus(
  _knowledgeId: string,
  _status: 'active' | 'rejected' | 'pending'
): Promise<void> {
  return;
}

export async function deleteKnowledge(_knowledgeId: string): Promise<void> {
  return;
}
