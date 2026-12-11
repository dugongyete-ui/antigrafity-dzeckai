// Scheduled-task API — local build: recurring agent runs are handled
// natively; signatures preserved, empty data.

export interface ScheduledTask {
  task_id: string;
  session_id: string;
  prompt: string;
  interval_minutes: number;
  next_run_at?: string | null;
  last_run_at?: string | null;
  run_count: number;
  is_active: boolean;
  created_at?: string | null;
}

export interface CreateScheduledTaskRequest {
  prompt: string;
  session_id?: string | null;
  interval_minutes: number;
}

export async function getScheduledTasks(): Promise<ScheduledTask[]> {
  return [];
}

export async function createScheduledTask(
  _request: CreateScheduledTaskRequest
): Promise<{ task_id: string; session_id: string }> {
  return { task_id: 'local', session_id: '' };
}

export async function toggleScheduledTask(
  _taskId: string,
  _isActive: boolean
): Promise<void> {
  return;
}

export async function deleteScheduledTask(_taskId: string): Promise<void> {
  return;
}
