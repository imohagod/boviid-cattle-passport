export interface FeedingGroupOption {
  groupName: string;
  inHerdCount: number;
  totalRegistryCount: number;
  milkTestsCount: number;
  latestMilkDate: string | null;
}

export interface FeedingGroupAnimalOption {
  id: number;
  invNumber: string | null;
  inzh: string | null;
  nickname: string | null;
  status: string | null;
}

export interface FeedingRecordItem {
  id: number;
  groupName: string;
  groupInHerdCount: number;
  feedType: string;
  quantityKg: number;
  periodStart: string;
  periodEnd: string;
  daysCount: number;
  avgKgPerDay: number;
  comment: string | null;
  createdByRole: string;
  createdByUser: string;
  createdAt: string;
  updatedAt: string;
  controlMilking: {
    testsCount: number;
    cowsTestedCount: number;
    avgMilkKg: number | null;
    minMilkKg: number | null;
    maxMilkKg: number | null;
    avgFatPct: number | null;
    avgProteinPct: number | null;
    testDates: string[];
  };
}

export interface FeedingGroupComparisonItem {
  groupName: string;
  inHerdCount: number;
  feedingRecordsCount: number;
  totalFeedKg: number;
  feedTypes: string[];
  feedingPeriodStart: string | null;
  feedingPeriodEnd: string | null;
  controlTestsCount: number;
  cowsTestedCount: number;
  avgControlMilkKg: number | null;
  avgFatPct: number | null;
  avgProteinPct: number | null;
  latestTestDate: string | null;
}

export interface SelectedAnimalFeedingComparison {
  animal: {
    id: number;
    invNumber: string | null;
    inzh: string | null;
    nickname: string | null;
    groupName: string | null;
    status: string | null;
  };
  milkTestsCount: number;
  avgMilkKg: number | null;
  avgFatPct: number | null;
  avgProteinPct: number | null;
  milkTests: Array<{
    id: number;
    testDate: string | null;
    milkKg: number | null;
    fatPct: number | null;
    proteinPct: number | null;
    scc: number | null;
    dim: number | null;
    lactationNumber: number | null;
  }>;
  groupFeedingRecords: Array<{
    id: number;
    feedType: string;
    quantityKg: number;
    periodStart: string;
    periodEnd: string;
    daysCount: number;
    avgKgPerDay: number;
    comment: string | null;
  }>;
  note: string;
}

export interface FeedingResponse {
  ok: boolean;
  filters: {
    group: string | null;
    from: string | null;
    to: string | null;
    animalId: number | null;
  };
  suggestedFeedTypes: string[];
  availableMilkRange: {
    totalTests: number;
    minDate: string | null;
    maxDate: string | null;
  };
  groups: FeedingGroupOption[];
  groupAnimals: FeedingGroupAnimalOption[];
  summary: {
    feedingRecordsCount: number;
    totalFeedKg: number;
    periodControlTestsCount: number;
    periodCowsTestedCount: number;
    periodAvgControlMilkKg: number | null;
    periodAvgFatPct: number | null;
    periodAvgProteinPct: number | null;
  };
  groupComparison: FeedingGroupComparisonItem[];
  records: FeedingRecordItem[];
  selectedAnimalComparison: SelectedAnimalFeedingComparison | null;
  methodology: {
    sourceNote: string;
    calculationNote: string;
    limitationsNote: string;
  };
}

export interface FeedingInputPayload {
  groupName: string;
  feedType: string;
  quantityKg: number;
  periodStart: string;
  periodEnd?: string | null;
  comment?: string;
}

async function parseJsonOrThrow<T>(response: Response): Promise<T> {
  let payload: (T & { ok?: boolean; error?: string }) | null = null;
  try {
    payload = (await response.json()) as T & { ok?: boolean; error?: string };
  } catch {
    throw new Error(`Сервер вернул некорректный ответ (${response.status})`);
  }
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.error || `Ошибка запроса (${response.status})`);
  }
  return payload;
}

export async function fetchFeeding(
  filters: {
    group?: string;
    from?: string;
    to?: string;
    animalId?: number | '';
  },
  headers: Record<string, string>
): Promise<FeedingResponse> {
  const params = new URLSearchParams();
  if (filters.group) params.set('group', filters.group);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.animalId) params.set('animalId', String(filters.animalId));
  const qs = params.toString();
  const response = await fetch(`/api/feeding${qs ? `?${qs}` : ''}`, {
    credentials: 'same-origin',
    headers,
  });
  return parseJsonOrThrow<FeedingResponse>(response);
}

export async function createFeedingRecord(
  input: FeedingInputPayload,
  headers: Record<string, string>
): Promise<{ ok: boolean; id: number }> {
  const response = await fetch('/api/feeding', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(response);
}

export async function updateFeedingRecord(
  id: number,
  input: FeedingInputPayload,
  headers: Record<string, string>
): Promise<{ ok: boolean; id: number }> {
  const response = await fetch(`/api/feeding/${id}`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(response);
}
