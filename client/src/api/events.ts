export interface BullOption {
  id: number;
  code: string;
  nickname: string;
  breed: string | null;
  supplier: string | null;
  country: string | null;
}

export interface EventsMetaResponse {
  ok: boolean;
  bulls: BullOption[];
  groups: string[];
}

export interface AuditLogItem {
  id: number;
  createdAt: string;
  userName: string;
  userRole: string;
  animalId: number | null;
  animalInv: string | null;
  animalInzh: string | null;
  animalNickname: string | null;
  action: string;
  entityType: string;
  summary: string;
  payload: Record<string, unknown> | null;
}

export interface AuditLogsResponse {
  ok: boolean;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  facets: {
    roles: string[];
    entityTypes: string[];
  };
  items: AuditLogItem[];
}

async function sendMutation(
  url: string,
  method: 'POST' | 'PATCH',
  body: Record<string, unknown>,
  roleHeaders: Record<string, string>
): Promise<{ ok: boolean; id?: number }> {
  const response = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...roleHeaders,
    },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as { ok?: boolean; id?: number; error?: string };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || `Ошибка сервера (${response.status})`);
  }
  return { ok: true, id: data.id };
}

export async function fetchEventsMeta(): Promise<EventsMetaResponse> {
  const response = await fetch('/api/events/meta');
  const data = (await response.json()) as EventsMetaResponse & { error?: string };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || 'Не удалось загрузить справочники форм');
  }
  return data;
}

export async function fetchAuditLogs(params: {
  role?: string;
  entityType?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<AuditLogsResponse> {
  const qs = new URLSearchParams();
  if (params.role && params.role !== 'all') qs.set('role', params.role);
  if (params.entityType && params.entityType !== 'all') qs.set('entityType', params.entityType);
  if (params.search) qs.set('search', params.search);
  qs.set('page', String(params.page ?? 1));
  qs.set('pageSize', String(params.pageSize ?? 25));

  const response = await fetch(`/api/audit?${qs.toString()}`);
  const data = (await response.json()) as AuditLogsResponse & { error?: string };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || 'Не удалось загрузить журнал изменений');
  }
  return data;
}

export function updateAnimalOrigin(
  animalId: number,
  body: Record<string, unknown>,
  headers: Record<string, string>
) {
  return sendMutation(`/api/animals/${animalId}/origin`, 'PATCH', body, headers);
}

export function createInsemination(
  animalId: number,
  body: Record<string, unknown>,
  headers: Record<string, string>
) {
  return sendMutation(`/api/animals/${animalId}/inseminations`, 'POST', body, headers);
}

export function createMovement(
  animalId: number,
  body: Record<string, unknown>,
  headers: Record<string, string>
) {
  return sendMutation(`/api/animals/${animalId}/movements`, 'POST', body, headers);
}

export function createVetTreatment(
  animalId: number,
  body: Record<string, unknown>,
  headers: Record<string, string>
) {
  return sendMutation(`/api/animals/${animalId}/vet-treatments`, 'POST', body, headers);
}

export function createVetEvent(
  animalId: number,
  body: Record<string, unknown>,
  headers: Record<string, string>
) {
  return sendMutation(`/api/animals/${animalId}/vet-events`, 'POST', body, headers);
}

export function createVaccination(
  animalId: number,
  body: Record<string, unknown>,
  headers: Record<string, string>
) {
  return sendMutation(`/api/animals/${animalId}/vaccinations`, 'POST', body, headers);
}

export function updateVaccinationObservation(
  animalId: number,
  eventId: number,
  body: Record<string, unknown>,
  headers: Record<string, string>
) {
  return sendMutation(
    `/api/animals/${animalId}/vaccinations/${eventId}/observation`,
    'PATCH',
    body,
    headers
  );
}

export function createCalving(
  animalId: number,
  body: Record<string, unknown>,
  headers: Record<string, string>
) {
  return sendMutation(`/api/animals/${animalId}/calvings`, 'POST', body, headers);
}

export function createMilkTest(
  animalId: number,
  body: Record<string, unknown>,
  headers: Record<string, string>
) {
  return sendMutation(`/api/animals/${animalId}/milk-tests`, 'POST', body, headers);
}
