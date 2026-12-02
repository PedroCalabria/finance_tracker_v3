import { formatMonthShort, type OccurrenceRow } from '@ff/shared';

/**
 * Faturas já pagas (ou encerradas) afetadas por uma mudança: mudar, excluir ou cancelar itens
 * delas não é bloqueado, mas a diferença vai para o "Ajuste da fatura" (ADR-0005).
 */
export function closedMonthsOf(rows: OccurrenceRow[]): string[] {
  return [...new Set(rows.filter((o) => o.invoice && o.invoice.status !== 'open' && o.displayStatus !== 'canceled').map((o) => o.invoice!.referenceMonth))].sort();
}

export function closedWarningText(months: string[]): string | null {
  if (!months.length) return null;
  return `Isso muda as faturas já pagas de ${months.map((m) => formatMonthShort(m, true)).join(', ')}. A diferença vai para o Ajuste de cada uma.`;
}
