export type ExpenseCategoryId = 'feed' | 'veterinary' | 'medicines' | 'other';

export interface ExpenseCategoryOption {
  id: ExpenseCategoryId;
  label: string;
}

export interface ExpenseCategorySummary {
  category: ExpenseCategoryId;
  label: string;
  totalAmount: number;
  count: number;
  sharePct: number;
}

export interface FinanceIncomeItem {
  id: number;
  periodStart: string;
  periodEnd: string;
  milkKg: number;
  pricePerKg: number;
  totalAmount: number;
  comment: string | null;
  createdByRole: string;
  createdByUser: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceExpenseItem {
  id: number;
  periodStart: string;
  periodEnd: string;
  category: ExpenseCategoryId;
  categoryLabel: string;
  amount: number;
  comment: string | null;
  createdByRole: string;
  createdByUser: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceResponse {
  ok: boolean;
  currency: string;
  currencySymbol: string;
  period: {
    from: string | null;
    to: string | null;
  };
  categories: ExpenseCategoryOption[];
  summary: {
    totalIncome: number;
    totalMilkKg: number;
    incomesCount: number;
    totalExpenses: number;
    expensesCount: number;
    balance: number;
    avgPricePerKg: number | null;
    expensesByCategory: ExpenseCategorySummary[];
  };
  incomes: FinanceIncomeItem[];
  expenses: FinanceExpenseItem[];
}

async function parseFinanceJson<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { ok?: boolean; error?: string };
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.error || `Ошибка сервера (${response.status})`);
  }
  return payload;
}

export async function fetchFinance(
  params: { from?: string; to?: string },
  headers: Record<string, string>
): Promise<FinanceResponse> {
  const qs = new URLSearchParams();
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  const queryStr = qs.toString();
  const response = await fetch(`/api/finance${queryStr ? `?${queryStr}` : ''}`, {
    headers,
  });
  return parseFinanceJson<FinanceResponse>(response);
}

export async function createFinanceIncome(
  body: Record<string, unknown>,
  headers: Record<string, string>
): Promise<{ ok: boolean; id: number; totalAmount: number }> {
  const response = await fetch('/api/finance/incomes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return parseFinanceJson(response);
}

export async function updateFinanceIncome(
  id: number,
  body: Record<string, unknown>,
  headers: Record<string, string>
): Promise<{ ok: boolean; id: number; totalAmount: number }> {
  const response = await fetch(`/api/finance/incomes/${id}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return parseFinanceJson(response);
}

export async function createFinanceExpense(
  body: Record<string, unknown>,
  headers: Record<string, string>
): Promise<{ ok: boolean; id: number }> {
  const response = await fetch('/api/finance/expenses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return parseFinanceJson(response);
}

export async function updateFinanceExpense(
  id: number,
  body: Record<string, unknown>,
  headers: Record<string, string>
): Promise<{ ok: boolean; id: number }> {
  const response = await fetch(`/api/finance/expenses/${id}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return parseFinanceJson(response);
}
