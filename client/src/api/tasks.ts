export type WithdrawalStatus = 'active' | 'upcoming' | 'needs_clarification' | 'finished';
export type TaskType = 'milk_withdrawal' | 'ultrasound' | 'incomplete_history' | 'manual';

export interface MilkWithdrawalItem {
  treatmentId: number;
  animalId: number | null;
  animalInv: string | null;
  animalInzh: string | null;
  animalNickname: string | null;
  animalGroup: string | null;
  animalStatus: string | null;
  animalRaw: string | null;
  animalUnresolved: boolean;
  unresolvedReason: string | null;
  eventDate: string | null;
  eventDateRaw: string | null;
  diagnosisRaw: string | null;
  drug: string | null;
  courseDays: number | null;
  milkWithdrawalDays: number | null;
  estimatedEndDate: string | null;
  cannotCalculateReason: string | null;
  withdrawalStatus: WithdrawalStatus;
  sourceKind: 'imported' | 'manual';
  sourceLabel: string;
  vetName: string | null;
}

export interface UnifiedTaskItem {
  id: string;
  manualTaskId: number | null;
  type: TaskType;
  typeLabel: string;
  animalId: number | null;
  animalInv: string | null;
  animalInzh: string | null;
  animalNickname: string | null;
  animalGroup: string | null;
  animalRaw: string | null;
  title: string;
  reason: string;
  dueDate: string | null;
  assignedRole: string;
  assignedUser: string | null;
  status: string;
  statusLabel: string;
  sourceKind: 'imported' | 'manual';
  sourceLabel: string;
  ruleExplanation: string;
  isManual: boolean;
  createdAt: string | null;
}

export interface TasksResponse {
  ok: boolean;
  formulaText: string;
  disclaimer: string;
  summary: {
    asOfDate: string;
    dataReferenceDate: string;
    withdrawals: {
      totalWithWithdrawal: number;
      activeCount: number;
      upcomingCount: number;
      unresolvedCount: number;
      visibleCount: number;
    };
    tasksByType: {
      milk_withdrawal: number;
      ultrasound: number;
      incomplete_history: number;
      manual: number;
    };
    totalTasks: number;
  };
  milkWithdrawals: MilkWithdrawalItem[];
  tasksPage: {
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    items: UnifiedTaskItem[];
  };
}

export async function fetchTasks(params: {
  asOf?: string;
  includeFinished?: boolean;
  type?: string;
  status?: string;
  assignee?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<TasksResponse> {
  const qs = new URLSearchParams();
  if (params.asOf) qs.set('asOf', params.asOf);
  if (params.includeFinished) qs.set('includeFinished', 'true');
  if (params.type && params.type !== 'all') qs.set('type', params.type);
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  if (params.assignee && params.assignee !== 'all') qs.set('assignee', params.assignee);
  if (params.search) qs.set('search', params.search);
  qs.set('page', String(params.page ?? 1));
  qs.set('pageSize', String(params.pageSize ?? 25));

  const response = await fetch(`/api/tasks?${qs.toString()}`);
  const data = (await response.json()) as TasksResponse & { error?: string };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || `Ошибка загрузки задач (${response.status})`);
  }
  return data;
}

export async function createManualTask(
  body: {
    title: string;
    reason: string;
    assignedRole: string;
    assignedUser?: string;
    dueDate?: string;
    animalId?: number | null;
  },
  headers: Record<string, string>
): Promise<{ ok: boolean; id: number }> {
  const response = await fetch('/api/tasks/manual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as { ok?: boolean; id?: number; error?: string };
  if (!response.ok || !data.ok || !data.id) {
    throw new Error(data.error || 'Не удалось создать задачу');
  }
  return { ok: true, id: data.id };
}

export async function updateManualTaskStatus(
  taskId: number,
  status: 'open' | 'in_progress' | 'done',
  headers: Record<string, string>
): Promise<void> {
  const response = await fetch(`/api/tasks/manual/${taskId}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ status }),
  });
  const data = (await response.json()) as { ok?: boolean; error?: string };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || 'Не удалось обновить статус задачи');
  }
}
