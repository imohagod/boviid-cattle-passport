import type { AnimalWarning, IssueSeverity } from './animals.ts';

export interface OverviewResponse {
  ok: boolean;
  hasData: boolean;
  referenceDate: string;
  totals: {
    totalAnimals: number;
    activeAnimals: number;
    disposedAnimals: number;
    activeIncomplete: number;
    allIncomplete: number;
    groupMismatches: number;
    reusedInvRecords: number;
    duplicateInzhRecords: number;
    unmatchedEventsCount: number;
  };
  milkSummary: {
    latestTestDate: string;
    cowsTested: number;
    avgMilkKg: number | null;
    totalMilkKg: number | null;
    highSccCount: number;
    newerSingleTestsCount?: number;
  } | null;
  byStatus: Array<{ status: string; count: number; sharePct: number }>;
  byGroupActive: Array<{
    group: string;
    count: number;
    sharePct: number;
    incompleteCount: number;
    mismatchCount: number;
  }>;
  bySexActive: Array<{ sex: string; count: number }>;
  incompleteReasons: Array<{
    code: string;
    label: string;
    description: string;
    applicabilityNote: string;
    severity: IssueSeverity;
    activeCount: number;
    allCount: number;
  }>;
  groupMismatchPreview: Array<{
    id: number;
    invNumberRaw: string | null;
    inzhRaw: string | null;
    nickname: string | null;
    registryGroupRaw: string | null;
    registryGroupCanonical: string | null;
    lastMoveGroupRaw: string | null;
    lastMoveGroupCanonical: string | null;
    lastMoveDate: string | null;
  }>;
  incompleteAnimalsPreview: Array<{
    id: number;
    invNumberRaw: string | null;
    inzhRaw: string | null;
    nickname: string | null;
    groupCanonical: string | null;
    warnings: AnimalWarning[];
  }>;
}

export async function fetchOverview(): Promise<OverviewResponse> {
  const response = await fetch('/api/overview');
  const data = (await response.json()) as OverviewResponse & { error?: string };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || `Ошибка загрузки обзора стада (${response.status})`);
  }
  return data;
}
