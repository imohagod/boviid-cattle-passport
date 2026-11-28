import type { DatabaseSync } from 'node:sqlite';
import { addDaysToIso } from '../import/normalizers.js';
import { getDataReferenceDate, loadAnimalSummaries } from './herdAnalytics.js';

export const WITHDRAWAL_FORMULA_TEXT =
  'Ориентировочная дата окончания = Дата начала лечения + (Курс лечения − 1 дн.) + Ожидание по молоку (дн.)';

export const WITHDRAWAL_DISCLAIMER =
  'Расчёт носит ориентировочный характер и не является подтверждённым юридическим правилом или ветеринарной рекомендацией. Необходимо сверять с инструкцией препарата и регламентом фермы. Автоматическая блокировка сдачи молока не подключена.';

export type WithdrawalStatus = 'active' | 'upcoming' | 'needs_clarification' | 'finished';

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

export type TaskType = 'milk_withdrawal' | 'ultrasound' | 'incomplete_history' | 'manual';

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

function getIncompleteAssignee(issueCodes: string[]): string {
  if (
    issueCodes.includes('older_6m_no_vet') ||
    issueCodes.includes('missing_inzh') ||
    issueCodes.includes('duplicate_inzh')
  ) {
    return 'Ветеринар';
  }
  if (issueCodes.includes('milking_no_milk') || issueCodes.includes('cow_no_calving')) {
    return 'Оператор';
  }
  return 'Зоотехник';
}

export function buildTasksPayload(
  db: DatabaseSync,
  options: {
    asOfDate?: string;
    includeFinishedWithdrawals?: boolean;
  } = {}
) {
  const dataReferenceDate = getDataReferenceDate(db);
  const asOfDate = options.asOfDate && /^\d{4}-\d{2}-\d{2}$/.test(options.asOfDate)
    ? options.asOfDate
    : dataReferenceDate;

  // 1. Milk withdrawal items from vet_treatments
  const vtRows = db
    .prepare(
      `SELECT vt.id, vt.animal_id, vt.animal_raw, vt.event_date, vt.event_date_raw,
              vt.diagnosis_raw, vt.drug, vt.course_days, vt.milk_withdrawal_days,
              vt.milk_withdrawal_until, vt.vet_name, vt.match_status, vt.source_row,
              a.inv_number_raw, a.inzh_raw, a.nickname, a.group_canonical, a.status_canonical
       FROM vet_treatments vt
       LEFT JOIN animals a ON a.id = vt.animal_id
       WHERE vt.milk_withdrawal_days > 0
          OR vt.milk_withdrawal_days IS NULL
          OR vt.event_date IS NULL
       ORDER BY vt.event_date DESC, vt.id DESC`
    )
    .all() as Array<{
    id: number;
    animal_id: number | null;
    animal_raw: string | null;
    event_date: string | null;
    event_date_raw: string | null;
    diagnosis_raw: string | null;
    drug: string | null;
    course_days: number | null;
    milk_withdrawal_days: number | null;
    milk_withdrawal_until: string | null;
    vet_name: string | null;
    match_status: string;
    source_row: number | null;
    inv_number_raw: string | null;
    inzh_raw: string | null;
    nickname: string | null;
    group_canonical: string | null;
    status_canonical: string | null;
  }>;

  const allWithdrawals: MilkWithdrawalItem[] = vtRows.map((r) => {
    const isManual = r.match_status === 'manual';
    const sourceKind: 'imported' | 'manual' = isManual ? 'manual' : 'imported';
    const sourceLabel = isManual
      ? 'Ручной ввод (Ветжурнал)'
      : `Импорт: лист «Ветжурнал»${r.source_row ? `, стр. ${r.source_row}` : ''}`;

    const animalUnresolved = r.animal_id === null;
    let unresolvedReason: string | null = null;
    if (animalUnresolved) {
      if (r.match_status === 'unmatched_nickname') {
        unresolvedReason = `Указана только кличка «${r.animal_raw ?? '—'}»; не связано автоматически`;
      } else {
        unresolvedReason = `Животное «${r.animal_raw ?? '—'}» неоднозначно или отсутствует в Реестре`;
      }
    }

    let estimatedEndDate: string | null = null;
    let cannotCalculateReason: string | null = null;

    if (!r.event_date) {
      cannotCalculateReason = `Не удалось определить дату лечения (исх: «${r.event_date_raw ?? 'пусто'}»)`;
    } else if (r.milk_withdrawal_days === null || r.milk_withdrawal_days <= 0) {
      cannotCalculateReason = 'Срок ожидания по молоку не указан или равен 0';
    } else if (r.course_days === null || r.course_days < 1) {
      cannotCalculateReason = 'Не указана длительность курса лечения — окончание не рассчитано';
    } else {
      estimatedEndDate =
        r.milk_withdrawal_until ?? addDaysToIso(r.event_date, (r.course_days - 1) + r.milk_withdrawal_days);
    }

    let withdrawalStatus: WithdrawalStatus;
    if (!estimatedEndDate || animalUnresolved) {
      withdrawalStatus = 'needs_clarification';
    } else if (r.event_date && r.event_date > asOfDate) {
      withdrawalStatus = 'upcoming';
    } else if (estimatedEndDate >= asOfDate) {
      withdrawalStatus = 'active';
    } else {
      withdrawalStatus = 'finished';
    }

    return {
      treatmentId: r.id,
      animalId: r.animal_id,
      animalInv: r.inv_number_raw,
      animalInzh: r.inzh_raw,
      animalNickname: r.nickname,
      animalGroup: r.group_canonical,
      animalStatus: r.status_canonical,
      animalRaw: r.animal_raw,
      animalUnresolved,
      unresolvedReason,
      eventDate: r.event_date,
      eventDateRaw: r.event_date_raw,
      diagnosisRaw: r.diagnosis_raw,
      drug: r.drug,
      courseDays: r.course_days,
      milkWithdrawalDays: r.milk_withdrawal_days,
      estimatedEndDate,
      cannotCalculateReason,
      withdrawalStatus,
      sourceKind,
      sourceLabel,
      vetName: r.vet_name,
    };
  });

  const activeWithdrawals = allWithdrawals.filter((w) => w.withdrawalStatus === 'active');
  const upcomingWithdrawals = allWithdrawals.filter((w) => w.withdrawalStatus === 'upcoming');
  const unresolvedWithdrawals = allWithdrawals.filter((w) => w.withdrawalStatus === 'needs_clarification');

  const visibleWithdrawals = options.includeFinishedWithdrawals
    ? allWithdrawals
    : allWithdrawals.filter((w) => w.withdrawalStatus !== 'finished');

  // Sort visible withdrawals: active first, then upcoming, then manual/latest needs_clarification
  const wdOrder: Record<WithdrawalStatus, number> = {
    active: 0,
    upcoming: 1,
    needs_clarification: 2,
    finished: 3,
  };
  visibleWithdrawals.sort((a, b) => {
    const o = wdOrder[a.withdrawalStatus] - wdOrder[b.withdrawalStatus];
    if (o !== 0) return o;
    return (b.eventDate ?? '').localeCompare(a.eventDate ?? '');
  });

  // 2. Build unified tasks list
  const tasks: UnifiedTaskItem[] = [];

  // 2a. Milk withdrawal tasks (active, upcoming, and unresolved/recent)
  for (const w of allWithdrawals) {
    if (w.withdrawalStatus === 'finished') continue;
    // Skip inactive disposed cows from old historical unmatched unless unresolved
    if (w.animalStatus && w.animalStatus !== 'в стаде' && w.withdrawalStatus !== 'needs_clarification') {
      continue;
    }

    const statusLabelMap: Record<WithdrawalStatus, string> = {
      active: 'Действует на дату',
      upcoming: 'Предстоит',
      needs_clarification: 'Требует уточнения',
      finished: 'Завершён',
    };

    const reasonParts: string[] = [
      `Лечение (${w.eventDate ?? 'без даты'}): ${w.drug ?? 'препарат не указан'}, ожидание ${w.milkWithdrawalDays ?? '—'} дн.`,
    ];
    if (w.cannotCalculateReason) reasonParts.push(w.cannotCalculateReason);
    if (w.unresolvedReason) reasonParts.push(w.unresolvedReason);

    tasks.push({
      id: `wd-${w.treatmentId}`,
      manualTaskId: null,
      type: 'milk_withdrawal',
      typeLabel: 'Срок ожидания по молоку',
      animalId: w.animalId,
      animalInv: w.animalInv,
      animalInzh: w.animalInzh,
      animalNickname: w.animalNickname,
      animalGroup: w.animalGroup,
      animalRaw: w.animalRaw,
      title: `Контроль молока: ${w.drug ?? 'лечение'}`,
      reason: reasonParts.join(' • '),
      dueDate: w.estimatedEndDate,
      assignedRole: 'Ветеринар',
      assignedUser: w.vetName,
      status: w.withdrawalStatus,
      statusLabel: statusLabelMap[w.withdrawalStatus],
      sourceKind: w.sourceKind,
      sourceLabel: w.sourceLabel,
      ruleExplanation: `${WITHDRAWAL_FORMULA_TEXT}. Контроль для оператора доения; ориентировочный расчёт, не автоблокировка.`,
      isManual: false,
      createdAt: w.eventDate,
    });
  }

  // 2b. Missing ultrasound tasks (inseminations without ultrasound date or result, active animals)
  const uziRows = db
    .prepare(
      `SELECT i.id, i.animal_id, i.inv_number_raw, i.event_date, i.event_date_raw,
              i.bull_raw, i.technician, i.ultrasound_date, i.ultrasound_result,
              i.match_status, i.source_row,
              a.inv_number_raw as reg_inv, a.inzh_raw, a.nickname, a.group_canonical
       FROM inseminations i
       JOIN animals a ON a.id = i.animal_id
       WHERE a.status_canonical = 'в стаде'
         AND (i.ultrasound_date IS NULL OR i.ultrasound_date = '' OR i.ultrasound_result IS NULL OR i.ultrasound_result = '')
       ORDER BY i.event_date DESC, i.id DESC`
    )
    .all() as Array<{
    id: number;
    animal_id: number;
    inv_number_raw: string | null;
    event_date: string | null;
    event_date_raw: string | null;
    bull_raw: string | null;
    technician: string | null;
    ultrasound_date: string | null;
    ultrasound_result: string | null;
    match_status: string;
    source_row: number | null;
    reg_inv: string | null;
    inzh_raw: string | null;
    nickname: string | null;
    group_canonical: string | null;
  }>;

  for (const u of uziRows) {
    const isManual = u.match_status === 'manual';
    const checkDue = u.event_date ? addDaysToIso(u.event_date, 32) : null;
    const isOverdue = Boolean(checkDue && checkDue <= asOfDate);

    let missingDesc = 'Нет записи о дате и результате УЗИ';
    if (u.ultrasound_date && !u.ultrasound_result) {
      missingDesc = 'Указана дата УЗИ, но нет записи о результате';
    } else if (!u.ultrasound_date && u.ultrasound_result) {
      missingDesc = 'Указан результат УЗИ, но отсутствует дата проведения';
    }

    tasks.push({
      id: `uzi-${u.id}`,
      manualTaskId: null,
      type: 'ultrasound',
      typeLabel: 'Осеменение без УЗИ',
      animalId: u.animal_id,
      animalInv: u.reg_inv ?? u.inv_number_raw,
      animalInzh: u.inzh_raw,
      animalNickname: u.nickname,
      animalGroup: u.group_canonical,
      animalRaw: u.inv_number_raw,
      title: `Проверка записи УЗИ (осеменение ${u.event_date ?? u.event_date_raw ?? '—'})`,
      reason: `${missingDesc}. Бык: ${u.bull_raw ?? '—'}. Не является диагнозом — требуется внесение или сверка с журналом УЗИ.`,
      dueDate: checkDue,
      assignedRole: 'Зоотехник',
      assignedUser: u.technician,
      status: isOverdue ? 'active' : 'upcoming',
      statusLabel: isOverdue ? 'Ожидает внесения (>32 дн.)' : 'Предстоящая проверка',
      sourceKind: isManual ? 'manual' : 'imported',
      sourceLabel: isManual
        ? 'Ручной ввод (Осеменения)'
        : `Импорт: лист «Осеменения»${u.source_row ? `, стр. ${u.source_row}` : ''}`,
      ruleExplanation:
        'Автоматически выявлено по строкам «Осеменения» животных в стаде, где отсутствует дата или результат УЗИ (ориентировочный срок контроля: дата осеменения + 32 дн.).',
      isManual: false,
      createdAt: u.event_date,
    });
  }

  // 2c. Incomplete history tasks (active herd)
  const { animals } = loadAnimalSummaries(db);
  for (const a of animals) {
    if (a.statusCanonical !== 'в стаде' || !a.hasIncompleteHistory) continue;
    tasks.push({
      id: `inc-${a.id}`,
      manualTaskId: null,
      type: 'incomplete_history',
      typeLabel: 'Неполная история',
      animalId: a.id,
      animalInv: a.invNumberRaw,
      animalInzh: a.inzhRaw,
      animalNickname: a.nickname,
      animalGroup: a.groupCanonical,
      animalRaw: a.invNumberRaw,
      title: `Дозаполнение данных (${a.warnings.length} замеч.)`,
      reason: a.warnings.map((w) => w.label).join('; '),
      dueDate: null,
      assignedRole: getIncompleteAssignee(a.issueCodes),
      assignedUser: null,
      status: 'needs_clarification',
      statusLabel: 'Требует проверки',
      sourceKind: 'imported',
      sourceLabel: `Импорт: лист «Реестр»${a.sourceRow ? `, стр. ${a.sourceRow}` : ''}`,
      ruleExplanation:
        'Автоматическая проверка применимых полей: ИНЖ, дубли, расхождение группы с перемещениями, дойки у дойных коров, отёлы у взрослых групп, родители для местного воспроизводства.',
      isManual: false,
      createdAt: a.birthDate,
    });
  }

  // 2d. Manual tasks created by staff
  const manualRows = db
    .prepare(
      `SELECT mt.*, a.inv_number_raw, a.inzh_raw, a.nickname, a.group_canonical
       FROM manual_tasks mt
       LEFT JOIN animals a ON a.id = mt.animal_id
       ORDER BY mt.id DESC`
    )
    .all() as Array<{
    id: number;
    animal_id: number | null;
    title: string;
    reason: string;
    task_type: string;
    due_date: string | null;
    assigned_role: string;
    assigned_user: string | null;
    status: string;
    created_by_role: string;
    created_by_user: string;
    created_at: string;
    inv_number_raw: string | null;
    inzh_raw: string | null;
    nickname: string | null;
    group_canonical: string | null;
  }>;

  const manualStatusLabels: Record<string, string> = {
    open: 'Открыта',
    in_progress: 'В работе',
    done: 'Выполнена',
  };

  for (const mt of manualRows) {
    tasks.push({
      id: `manual-${mt.id}`,
      manualTaskId: mt.id,
      type: 'manual',
      typeLabel: 'Ручная задача',
      animalId: mt.animal_id,
      animalInv: mt.inv_number_raw,
      animalInzh: mt.inzh_raw,
      animalNickname: mt.nickname,
      animalGroup: mt.group_canonical,
      animalRaw: mt.inv_number_raw,
      title: mt.title,
      reason: mt.reason,
      dueDate: mt.due_date,
      assignedRole: mt.assigned_role,
      assignedUser: mt.assigned_user,
      status: mt.status,
      statusLabel: manualStatusLabels[mt.status] ?? mt.status,
      sourceKind: 'manual',
      sourceLabel: `Создал(а): ${mt.created_by_role} (${mt.created_by_user})`,
      ruleExplanation: 'Задача создана сотрудником вручную.',
      isManual: true,
      createdAt: mt.created_at,
    });
  }

  const summary = {
    asOfDate,
    dataReferenceDate,
    withdrawals: {
      totalWithWithdrawal: allWithdrawals.length,
      activeCount: activeWithdrawals.length,
      upcomingCount: upcomingWithdrawals.length,
      unresolvedCount: unresolvedWithdrawals.length,
      visibleCount: visibleWithdrawals.length,
    },
    tasksByType: {
      milk_withdrawal: tasks.filter((t) => t.type === 'milk_withdrawal').length,
      ultrasound: tasks.filter((t) => t.type === 'ultrasound').length,
      incomplete_history: tasks.filter((t) => t.type === 'incomplete_history').length,
      manual: tasks.filter((t) => t.type === 'manual').length,
    },
    totalTasks: tasks.length,
  };

  return {
    formulaText: WITHDRAWAL_FORMULA_TEXT,
    disclaimer: WITHDRAWAL_DISCLAIMER,
    summary,
    milkWithdrawals: visibleWithdrawals,
    tasks,
  };
}
