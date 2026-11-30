export interface HealthResponse {
  ok: boolean;
  service: string;
  dbReady: boolean;
  dbFile: string;
  tablesCount: number;
  counts: Record<string, number>;
  referenceExcelExists?: boolean;
  isDemoSeed?: boolean;
  authRequired?: boolean;
  implementedStage: number;
  features: {
    sqlite: boolean;
    excelImport: boolean;
    realAnimalsRegistry: boolean;
    animalPassport: boolean;
    rolePermissions: boolean;
    tasksEngine: boolean;
  };
  timestamp: string;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch('/api/health', { credentials: 'same-origin' });
  if (!response.ok) {
    throw new Error(`Сервер вернул код ${response.status}`);
  }
  return (await response.json()) as HealthResponse;
}
