import type * as XLSX from 'xlsx';

export interface ParsedDateResult {
  iso: string | null;
  raw: string;
  wasNormalized: boolean;
  invalid: boolean;
}

export interface ParsedDecimalResult {
  value: number | null;
  raw: string;
  wasNormalized: boolean;
  invalid: boolean;
}

export interface NormalizedInzhResult {
  norm: string | null;
  raw: string;
  wasNormalized: boolean;
}

export interface BullRecord {
  id: number;
  code: string;
  nickname: string;
}

export function cellToRawString(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) {
    return '';
  }

  if (cell.t === 's') {
    return String(cell.v).trim();
  }

  if (cell.t === 'n') {
    if (cell.w && /[./-]/.test(cell.w)) {
      return cell.w.trim();
    }
    if (typeof cell.v === 'number') {
      return Number.isInteger(cell.v) ? String(cell.v) : String(cell.v);
    }
  }

  if (cell.w) {
    return String(cell.w).trim();
  }

  return String(cell.v).trim();
}

export function cellToIdentifierRaw(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) {
    return '';
  }

  if (cell.t === 's') {
    return String(cell.v).trim();
  }

  if (cell.t === 'n' && typeof cell.v === 'number') {
    if (Number.isInteger(cell.v)) {
      return String(cell.v);
    }
    return String(cell.v).trim();
  }

  return String(cell.v).trim();
}

function buildValidIsoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseExcelDate(cell: XLSX.CellObject | undefined): ParsedDateResult {
  if (!cell || cell.v === undefined || cell.v === null) {
    return { iso: null, raw: '', wasNormalized: false, invalid: false };
  }

  if (cell.t === 'n' && typeof cell.v === 'number') {
    const serial = cell.v;
    const raw = cell.w ? cell.w.trim() : String(serial);
    if (serial >= 20000 && serial <= 70000) {
      const utcMs = Math.round((serial - 25569) * 86400 * 1000);
      const dt = new Date(utcMs);
      const iso = buildValidIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      if (iso) {
        return { iso, raw, wasNormalized: true, invalid: false };
      }
    }
    return { iso: null, raw, wasNormalized: false, invalid: true };
  }

  const raw = String(cell.v).trim();
  if (!raw) {
    return { iso: null, raw: '', wasNormalized: false, invalid: false };
  }

  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (match) {
    const iso = buildValidIsoDate(Number(match[1]), Number(match[2]), Number(match[3]));
    return { iso, raw, wasNormalized: false, invalid: iso === null };
  }

  match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(raw);
  if (match) {
    const iso = buildValidIsoDate(Number(match[3]), Number(match[2]), Number(match[1]));
    return { iso, raw, wasNormalized: true, invalid: iso === null };
  }

  match = /^(\d{1,2})\.(\d{1,2})\.(\d{2})$/.exec(raw);
  if (match) {
    const yy = Number(match[3]);
    const fullYear = yy < 50 ? 2000 + yy : 1900 + yy;
    const iso = buildValidIsoDate(fullYear, Number(match[2]), Number(match[1]));
    return { iso, raw, wasNormalized: true, invalid: iso === null };
  }

  match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  if (match) {
    const iso = buildValidIsoDate(Number(match[3]), Number(match[2]), Number(match[1]));
    return { iso, raw, wasNormalized: true, invalid: iso === null };
  }

  match = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(raw);
  if (match) {
    const iso = buildValidIsoDate(Number(match[1]), Number(match[2]), Number(match[3]));
    return { iso, raw, wasNormalized: true, invalid: iso === null };
  }

  return { iso: null, raw, wasNormalized: false, invalid: true };
}

export function parseDecimal(cell: XLSX.CellObject | undefined): ParsedDecimalResult {
  if (!cell || cell.v === undefined || cell.v === null) {
    return { value: null, raw: '', wasNormalized: false, invalid: false };
  }

  if (cell.t === 'n' && typeof cell.v === 'number') {
    const raw = cell.w ? cell.w.trim() : String(cell.v);
    return {
      value: Number.isFinite(cell.v) ? cell.v : null,
      raw,
      wasNormalized: false,
      invalid: !Number.isFinite(cell.v),
    };
  }

  const raw = String(cell.v).trim();
  if (!raw) {
    return { value: null, raw: '', wasNormalized: false, invalid: false };
  }

  const hasComma = raw.includes(',');
  const cleaned = raw.replace(/\s+/g, '').replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return { value: null, raw, wasNormalized: false, invalid: true };
  }

  const num = Number(cleaned);
  return {
    value: Number.isFinite(num) ? num : null,
    raw,
    wasNormalized: hasComma,
    invalid: !Number.isFinite(num),
  };
}

export function parseIntValue(cell: XLSX.CellObject | undefined): ParsedDecimalResult {
  const res = parseDecimal(cell);
  if (res.value === null) {
    return res;
  }
  return {
    value: Math.round(res.value),
    raw: res.raw,
    wasNormalized: res.wasNormalized,
    invalid: res.invalid,
  };
}

export function normalizeInzh(rawInput: string): NormalizedInzhResult {
  const raw = rawInput.trim();
  if (!raw) {
    return { norm: null, raw: '', wasNormalized: false };
  }

  const compact = raw.replace(/\s+/g, '').toUpperCase();
  const shortMatch = /^T(\d{9})$/.exec(compact);
  if (shortMatch) {
    const norm = `KZT${shortMatch[1]}`;
    return { norm, raw, wasNormalized: true };
  }

  const fullMatch = /^KZT(\d{9})$/.exec(compact);
  if (fullMatch) {
    const norm = `KZT${fullMatch[1]}`;
    return { norm, raw, wasNormalized: norm !== raw };
  }

  return { norm: compact, raw, wasNormalized: compact !== raw };
}

export function addDaysToIso(isoDate: string | null, days: number): string | null {
  if (!isoDate) return null;
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return buildValidIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function canonicalizeBreed(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (!v) return '';
  if (v === 'голштинская' || v === 'голшт.') return 'Голштинская';
  if (v === 'голштино-фризская') return 'Голштино-фризская';
  if (v === 'черно-пестрая' || v === 'чёрно-пёстрая' || v === 'ч/п' || v === 'черно-пестр.') {
    return 'Чёрно-пёстрая';
  }
  if (v.includes('ангус')) return 'Ангус × голштинская';
  if (v === 'помесь') return 'Помесь';
  return raw.trim();
}

export function canonicalizeGroup(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (!v) return '';
  if (v === 'дойное 1' || v === 'дойная гр. 1' || v === 'дойн.1') return 'Дойное 1';
  if (v === 'дойное 2' || v === 'дойная гр. 2') return 'Дойное 2';
  if (v === 'сухостой' || v === 'сухостойные') return 'Сухостой';
  if (v === 'телки 6-12 мес' || v === 'тёлки 6-12 мес.') return 'Тёлки 6-12 мес.';
  if (v === 'телки 3-6 мес') return 'Тёлки 3-6 мес.';
  if (v === 'телки случного возраста') return 'Тёлки случного возраста';
  return raw.trim();
}

export function canonicalizeStatus(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (!v) return '';
  if (v === 'в стаде') return 'в стаде';
  if (v === 'продан' || v === 'продана') return 'продано';
  if (v === 'выбыл' || v === 'выбыла') return 'выбыло';
  if (v === 'выбракована' || v === 'выбракован') return 'выбраковано';
  if (v === 'погибла' || v === 'погиб') return 'гибель';
  return raw.trim();
}

export function canonicalizeDiagnosis(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (!v) return '';
  if (v.includes('мастит')) return 'Мастит';
  if (v.includes('эндометрит')) return 'Эндометрит';
  if (v.includes('кетоз')) return 'Кетоз';
  if (v.includes('задержание последа')) return 'Задержание последа';
  if (
    v.includes('пододерматит') ||
    v.includes('ламинит') ||
    v.includes('мортелларо') ||
    v.includes('язва подошвы') ||
    v.includes('хромота')
  ) {
    return 'Болезни копыт и хромота';
  }
  if (v.includes('гипокальциемия') || v.includes('родильный парез')) {
    return 'Гипокальциемия / парез';
  }
  if (v.includes('прерывание стельности')) return 'Прерывание стельности';
  return raw.trim();
}

export function canonicalizeVetResult(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (!v) return '';
  if (v === 'отр.' || v === 'отр' || v === '-' || v === 'отрицательно') {
    return 'отрицательно';
  }
  if (v === 'пол.' || v === 'пол' || v === 'положительно') {
    return 'положительно';
  }
  return raw.trim();
}

export function resolveBullId(raw: string, bulls: BullRecord[]): number | null {
  const val = raw.trim();
  if (!val) return null;
  const upper = val.toUpperCase();

  for (const bull of bulls) {
    if (upper === bull.code.toUpperCase()) return bull.id;
  }
  for (const bull of bulls) {
    if (upper === bull.nickname.toUpperCase()) return bull.id;
  }
  for (const bull of bulls) {
    if (upper.includes(bull.code.toUpperCase())) return bull.id;
  }
  for (const bull of bulls) {
    if (upper.includes(bull.nickname.toUpperCase())) return bull.id;
  }
  return null;
}
