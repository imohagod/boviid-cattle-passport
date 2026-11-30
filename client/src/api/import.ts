export interface IssueReasonSummary {
  type: string;
  label: string;
  count: number;
  severity: 'error' | 'warning' | 'info';
}

export interface SheetImportReport {
  sheetName: string;
  tableName: string;
  totalRows: number;
  insertedRows: number;
  matchedRows: number;
  unmatchedOrAmbiguousRows: number;
  skippedRows: number;
  normalizedFormatsCount: number;
  issuesCount: number;
  topReasons: IssueReasonSummary[];
}

export interface ImportSummary {
  filename: string;
  sourceType: 'reference' | 'upload' | 'demo_seed';
  fileHash: string;
  durationMs: number;
  totalRows: number;
  totalInserted: number;
  totalMatched: number;
  totalUnmatchedOrAmbiguous: number;
  totalSkipped: number;
  totalIssues: number;
  sheets: SheetImportReport[];
}

export interface ImportRunResult {
  ok: boolean;
  runId: number;
  alreadyImported?: boolean;
  summary: ImportSummary;
}

export interface ImportIssueItem {
  id: number;
  sheetName: string;
  rowNumber: number | null;
  issueType: string;
  severity: 'error' | 'warning' | 'info';
  rawIdentifier: string | null;
  rawValue: string | null;
  message: string;
  rawRow: Record<string, string> | null;
}

export interface ImportIssuesResponse {
  ok: boolean;
  total: number;
  page: number;
  pageSize: number;
  issueTypes: Array<{ issue_type: string; label?: string; severity: string; count: number }>;
  items: ImportIssueItem[];
}

async function parseJsonOrThrow<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { ok?: boolean; error?: string };
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.error || `Ошибка сервера (${response.status})`);
  }
  return payload;
}

export async function importReferenceExcel(
  replace = false,
  headers?: Record<string, string>
): Promise<ImportRunResult> {
  const response = await fetch(`/api/import/reference?replace=${replace ? 'true' : 'false'}`, {
    method: 'POST',
    headers,
  });
  return parseJsonOrThrow<ImportRunResult>(response);
}

export async function uploadExcelFile(
  file: File,
  replace = false,
  headers?: Record<string, string>
): Promise<ImportRunResult> {
  const form = new FormData();
  form.append('file', file);
  const response = await fetch(`/api/import/upload?replace=${replace ? 'true' : 'false'}`, {
    method: 'POST',
    headers,
    body: form,
  });
  return parseJsonOrThrow<ImportRunResult>(response);
}

export async function fetchLatestImport(): Promise<{
  ok: boolean;
  run: {
    runId: number;
    filename: string;
    sourceType: 'reference' | 'upload' | 'demo_seed' | null;
    startedAt: string;
    finishedAt: string | null;
    status: string;
    summary: ImportSummary;
  } | null;
}> {
  const response = await fetch('/api/import/latest');
  return parseJsonOrThrow(response);
}

export async function fetchImportIssues(
  runId: number,
  params: {
    sheet?: string;
    issueType?: string;
    severity?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }
): Promise<ImportIssuesResponse> {
  const qs = new URLSearchParams();
  if (params.sheet && params.sheet !== 'all') qs.set('sheet', params.sheet);
  if (params.issueType && params.issueType !== 'all') qs.set('issueType', params.issueType);
  if (params.severity && params.severity !== 'all') qs.set('severity', params.severity);
  if (params.search) qs.set('search', params.search);
  qs.set('page', String(params.page ?? 1));
  qs.set('pageSize', String(params.pageSize ?? 15));

  const response = await fetch(`/api/import/runs/${runId}/issues?${qs.toString()}`);
  return parseJsonOrThrow<ImportIssuesResponse>(response);
}
