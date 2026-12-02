import type { OccurrenceRow } from './api-types';
import { METHOD_LABEL, type DisplayStatus } from './domain';

/**
 * Filtros por coluna da tabela do mês (ADR-0009): regra pura, aplicada no navegador sobre as
 * linhas já carregadas. Texto ("contém", sem maiúsculas nem acentos), opções (várias marcáveis)
 * e faixa (de/até, inclusiva). As opções e a filtragem usam os mesmos acessores.
 */

export type TextColumn = 'service' | 'note';
export type OptionColumn = 'category' | 'person' | 'installment' | 'method' | 'account' | 'status';
export type RangeColumn = 'purchase' | 'value' | 'due' | 'paid';
export type FilterColumn = TextColumn | OptionColumn | RangeColumn;

/** Faixa: centavos no Valor, `YYYY-MM-DD` nas datas. Limites ausentes não restringem. */
export interface FilterRange<T extends number | string = number | string> {
  from?: T | null;
  to?: T | null;
}

export interface ColumnFilters {
  text: Partial<Record<TextColumn, string>>;
  options: Partial<Record<OptionColumn, string[]>>;
  range: { purchase?: FilterRange<string>; value?: FilterRange<number>; due?: FilterRange<string>; paid?: FilterRange<string> };
}

export const emptyFilters = (): ColumnFilters => ({ text: {}, options: {}, range: {} });

export const NO_CATEGORY = 'Sem categoria';
export const NO_ACCOUNT = 'Sem banco';
export const ME = 'Eu';
export const PAYEE_PREFIX = 'Pagar a ';

/** Texto para comparar: sem acentos, minúsculo, espaços simples. */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const STATUS_LABEL: Record<DisplayStatus, [expense: string, income: string]> = {
  paid: ['Pago', 'Recebido'],
  pending: ['A pagar', 'A receber'],
  partial: ['Parcial', 'Parcial'],
  late: ['Atrasado', 'Atrasado'],
  canceled: ['Cancelado', 'Cancelado'],
  invoice_open: ['Fatura em aberto', 'Fatura em aberto'],
  invoice_late: ['Fatura atrasada', 'Fatura atrasada'],
  invoice_paid: ['Fatura paga', 'Fatura paga'],
  invoice_carried: ['Fatura parcialmente paga', 'Fatura parcialmente paga'],
};

/** Rótulo de Status de uma linha para o filtro (projeções: "Previsto"). */
export function statusLabel(r: OccurrenceRow): string {
  if (r.projected) return 'Previsto';
  return STATUS_LABEL[r.displayStatus][r.type === 'income' ? 1 : 0];
}

/** O valor exibido na linha: o pago, quando foi quitado com valor diferente do previsto. */
export function shownCents(r: OccurrenceRow): number {
  return r.paidCents > 0 && r.paidCents !== r.expectedCents && r.displayStatus === 'paid' ? r.paidCents : r.expectedCents;
}

const FORM_LABEL = { single: 'Única', installment: 'Parcelada', recurring: 'Recorrente' } as const;

/** Valores de uma linha numa coluna de opções (Responsável pode ter dois: a pessoa e o "Pagar a"). */
function optionValues(r: OccurrenceRow, col: OptionColumn): string[] {
  switch (col) {
    case 'category':
      return [r.category?.name ?? NO_CATEGORY];
    case 'person':
      return [r.person?.name ?? ME, ...(r.payee ? [`${PAYEE_PREFIX}${r.payee.name}`] : [])];
    case 'installment':
      return [FORM_LABEL[r.form]];
    case 'method':
      return [METHOD_LABEL[r.method]];
    case 'account':
      return [r.account?.name ?? NO_ACCOUNT];
    case 'status':
      return [statusLabel(r)];
  }
}

function rangeValue(r: OccurrenceRow, col: RangeColumn): number | string | null {
  if (col === 'value') return shownCents(r);
  if (col === 'purchase') return r.purchaseDate;
  if (col === 'due') return r.dueDate;
  return r.payments.at(-1)?.paidAt ?? null;
}

const textValue = (r: OccurrenceRow, col: TextColumn) => (col === 'service' ? r.description : (r.note ?? ''));

const inRange = (v: number | string | null, f: FilterRange): boolean => {
  const hasFrom = f.from != null && f.from !== '';
  const hasTo = f.to != null && f.to !== '';
  if (!hasFrom && !hasTo) return true;
  if (v == null) return false;
  if (hasFrom && v < f.from!) return false;
  if (hasTo && v > f.to!) return false;
  return true;
};

const rangeActive = (f?: FilterRange) => !!f && ((f.from != null && f.from !== '') || (f.to != null && f.to !== ''));

/** Colunas com filtro ativo (para o destaque e para "Filtros (N)"). */
export function activeColumns(f: ColumnFilters): FilterColumn[] {
  const out: FilterColumn[] = [];
  for (const [k, v] of Object.entries(f.text)) if (v && v.trim()) out.push(k as TextColumn);
  for (const [k, v] of Object.entries(f.options)) if (v && v.length) out.push(k as OptionColumn);
  for (const [k, v] of Object.entries(f.range)) if (rangeActive(v)) out.push(k as RangeColumn);
  return out;
}

/** As linhas que passam em todos os filtros (E entre colunas; OU entre as opções marcadas). */
export function applyFilters(rows: OccurrenceRow[], f: ColumnFilters): OccurrenceRow[] {
  const texts = Object.entries(f.text)
    .filter(([, v]) => v && v.trim())
    .map(([k, v]) => [k as TextColumn, foldText(v!)] as const);
  const opts = Object.entries(f.options)
    .filter(([, v]) => v && v.length)
    .map(([k, v]) => [k as OptionColumn, new Set(v)] as const);
  const ranges = Object.entries(f.range)
    .filter(([, v]) => rangeActive(v))
    .map(([k, v]) => [k as RangeColumn, v!] as const);
  if (!texts.length && !opts.length && !ranges.length) return rows;
  return rows.filter(
    (r) =>
      texts.every(([col, q]) => foldText(textValue(r, col)).includes(q)) &&
      opts.every(([col, set]) => optionValues(r, col).some((v) => set.has(v))) &&
      ranges.every(([col, range]) => inRange(rangeValue(r, col), range)),
  );
}

export interface FilterOption {
  value: string;
  label: string;
  /** Responsável: as pessoas a quem pagar ficam no grupo "Pagar a". */
  group?: 'payee';
}

/**
 * Opções de uma coluna, com os valores presentes nas linhas e os já marcados (uma opção marcada
 * que sumiu no mês novo continua na lista, para poder ser desmarcada). Ordem alfabética; "Eu"
 * primeiro; "Sem categoria"/"Sem banco" no fim; o grupo "Pagar a" depois das pessoas.
 */
export function optionsFor(rows: OccurrenceRow[], col: OptionColumn, selected: string[] = []): FilterOption[] {
  const values = new Set<string>(selected);
  for (const r of rows) for (const v of optionValues(r, col)) values.add(v);
  const rank = (v: string) => (v === ME ? 0 : v === NO_CATEGORY || v === NO_ACCOUNT ? 2 : col === 'person' && v.startsWith(PAYEE_PREFIX) ? 3 : 1);
  return [...values]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'pt-BR'))
    .map((v) =>
      col === 'person' && v.startsWith(PAYEE_PREFIX) ? { value: v, label: v.slice(PAYEE_PREFIX.length), group: 'payee' as const } : { value: v, label: v },
    );
}
