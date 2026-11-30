export const ENTITY_TYPE_LABELS: Record<string, string> = {
  origin: 'Происхождение',
  insemination: 'Осеменение',
  movement: 'Перемещение',
  vet_treatment: 'Лечение',
  vet_event: 'Ветмероприятие',
  vaccination: 'Вакцинация',
  calving: 'Отёл',
  milk_test: 'Контрольная дойка',
  import_runs: 'Импорт Excel',
  manual_task: 'Ручная задача',
  finance_income: 'Доход (молоко)',
  finance_expense: 'Расход',
  user_account: 'Учётная запись',
  feeding_record: 'Кормление',
};

export const MATCH_STATUS_LABELS: Record<string, string> = {
  ambiguous: 'Неоднозначный номер',
  unmatched: 'Не найдено в Реестре',
  unmatched_nickname: 'Только кличка (не связано)',
  duplicate_inzh: 'Дубль ИНЖ',
  manual: 'Ручной ввод',
};

export const ISSUE_TYPE_LABELS: Record<string, string> = {
  missing_inzh: 'Отсутствует ИНЖ',
  duplicate_inzh: 'Повторяющийся ИНЖ в Реестре (не объединены автоматически)',
  duplicate_inzh_conflict: 'Конфликт с дублирующимся ИНЖ (не привязано автоматически)',
  reused_inv_number: 'Повторное использование инв. № разными животными',
  ambiguous_inv_period: 'Неоднозначный инв. № на дату события',
  inv_not_in_registry: 'Инв. № отсутствует в Реестре',
  inzh_not_in_registry: 'ИНЖ отсутствует в Реестре',
  calf_not_in_registry: 'Инв. № телёнка отсутствует в Реестре (бычок не внесён в Реестр)',
  nickname_only_not_linked: 'Указана только кличка — не связано автоматически',
  inv_nickname_mismatch: 'Кличка в строке не совпадает с Реестром',
  ambiguous_mother: 'Не удалось однозначно определить мать',
  unmatched_mother: 'Мать не найдена в Реестре',
  unmatched_bull: 'Бык не найден в справочнике «Быки»',
  missing_ultrasound: 'Не заполнены дата/результат УЗИ',
  zero_lactation: 'Указана нулевая лактация (0)',
  missing_calf_inv: 'Отсутствует инв. № телёнка',
  missing_calf_weight: 'Не указан вес телёнка',
  missing_lab_metrics: 'Отсутствуют лабораторные показатели (жир, белок, SCC)',
  missing_to_group: 'Не указана целевая группа («Куда»)',
  missing_live_weight: 'Не указан живой вес при выбытии',
  invalid_date: 'Нераспознанный формат даты',
  invalid_number: 'Некорректное числовое значение',
};

export function formatLocalDateTime(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '—';
  const trimmed = raw.trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) {
    return trimmed;
  }
  return dt.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatTenge(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return `${value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₸`;
}
