export type IssueSeverity = 'error' | 'warning' | 'info';

export interface AnimalWarning {
  code: string;
  label: string;
  message: string;
  severity: IssueSeverity;
}

export interface AnimalListItem {
  id: number;
  invNumberRaw: string | null;
  inzhRaw: string | null;
  inzhNorm: string | null;
  nickname: string | null;
  sex: string | null;
  breedRaw: string | null;
  breedCanonical: string | null;
  birthDate: string | null;
  birthDateRaw: string | null;
  origin: string | null;
  groupRaw: string | null;
  groupCanonical: string | null;
  statusRaw: string | null;
  statusCanonical: string | null;
  note: string | null;
  sourceRow: number | null;
  disposalDate: string | null;
  disposalType: string | null;
  lastMoveDate: string | null;
  lastMoveGroupRaw: string | null;
  lastMoveGroupCanonical: string | null;
  lastMoveEmptyTo: boolean;
  isReusedInv: boolean;
  reusedInvCount: number;
  isDuplicateInzh: boolean;
  duplicateInzhCount: number;
  warnings: AnimalWarning[];
  issueCodes: string[];
  hasIncompleteHistory: boolean;
}

export interface AnimalsQuery {
  search?: string;
  group?: string;
  status?: string;
  sex?: string;
  issue?: string;
  page?: number;
  pageSize?: number;
}

export interface AnimalsListResponse {
  ok: boolean;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  disambiguation: {
    ambiguous: boolean;
    reason: string;
    message: string;
  } | null;
  facets: {
    groups: string[];
    statuses: string[];
    sexes: string[];
    issues: Array<{ code: string; label: string }>;
  };
  items: AnimalListItem[];
}

export interface TimelineEvent {
  id: string;
  date: string | null;
  dateRaw: string | null;
  category:
    | 'birth'
    | 'arrival'
    | 'insemination'
    | 'ultrasound'
    | 'calving'
    | 'milk_test'
    | 'vet_treatment'
    | 'vet_event'
    | 'vaccination'
    | 'movement'
    | 'disposal';
  categoryLabel: string;
  title: string;
  details: string;
  sourceSheet: string;
  sourceAuthor: string | null;
  sourceRow: number | null;
}

export interface AnimalPassportResponse {
  ok: boolean;
  animal: AnimalListItem & {
    originCountryNumber: string | null;
    arrivalDate: string | null;
    arrivalDateRaw: string | null;
    motherRaw: string | null;
    fatherRaw: string | null;
  };
  originLinks: {
    mother: {
      id: number;
      invNumberRaw: string | null;
      inzhRaw: string | null;
      nickname: string | null;
      statusCanonical: string | null;
    } | null;
    father: {
      id: number;
      code: string;
      nickname: string;
      breed: string | null;
      supplier: string | null;
      country: string | null;
    } | null;
    offspring: Array<{
      id: number;
      inv_number_raw: string | null;
      inzh_raw: string | null;
      nickname: string | null;
      sex: string | null;
      birth_date: string | null;
      status_canonical: string | null;
      group_canonical: string | null;
    }>;
    birthCalvingRecord: Record<string, unknown> | null;
  };
  sameInvAnimals: Array<{
    id: number;
    invNumberRaw: string | null;
    inzhRaw: string | null;
    nickname: string | null;
    birthDate: string | null;
    disposalDate: string | null;
    statusCanonical: string | null;
  }>;
  sameInzhAnimals: Array<{
    id: number;
    invNumberRaw: string | null;
    inzhRaw: string | null;
    nickname: string | null;
    birthDate: string | null;
    statusCanonical: string | null;
    note: string | null;
  }>;
  inseminations: Array<Record<string, unknown>>;
  calvings: Array<Record<string, unknown>>;
  milkTests: Array<Record<string, unknown>>;
  lactationSummary: Array<{
    lactation_number: number | null;
    tests_count: number;
    first_test_date: string | null;
    last_test_date: string | null;
    avg_milk_kg: number | null;
    max_milk_kg: number | null;
    avg_fat_pct: number | null;
    avg_protein_pct: number | null;
    avg_scc: number | null;
    max_scc: number | null;
  }>;
  vetTreatments: Array<Record<string, unknown>>;
  vetEvents: Array<Record<string, unknown>>;
  vaccinations?: Array<Record<string, unknown>>;
  diagnosticVetEvents?: Array<Record<string, unknown>>;
  movements: Array<Record<string, unknown>>;
  disposals: Array<Record<string, unknown>>;
  timeline: TimelineEvent[];
  unlinkedCandidates: {
    vetNicknameOnly: Array<Record<string, unknown>>;
    ambiguousEvents: Array<Record<string, unknown>>;
  };
  auditLogs: Array<{
    id: number;
    created_at: string;
    user_name: string;
    user_role: string;
    action: string;
    entity_type: string;
    summary: string;
    payload_json: string | null;
  }>;
}

export async function fetchAnimals(query: AnimalsQuery): Promise<AnimalsListResponse> {
  const qs = new URLSearchParams();
  if (query.search) qs.set('search', query.search);
  if (query.group && query.group !== 'all') qs.set('group', query.group);
  if (query.status && query.status !== 'all') qs.set('status', query.status);
  if (query.sex && query.sex !== 'all') qs.set('sex', query.sex);
  if (query.issue && query.issue !== 'all') qs.set('issue', query.issue);
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));

  const response = await fetch(`/api/animals?${qs.toString()}`);
  const data = (await response.json()) as AnimalsListResponse & { error?: string };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || `Ошибка загрузки животных (${response.status})`);
  }
  return data;
}

export async function fetchAnimalPassport(id: number): Promise<AnimalPassportResponse> {
  const response = await fetch(`/api/animals/${id}`);
  const data = (await response.json()) as AnimalPassportResponse & { error?: string };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || `Ошибка загрузки паспорта (${response.status})`);
  }
  return data;
}
