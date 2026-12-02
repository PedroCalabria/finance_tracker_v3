import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { activeColumns, addMonths, applyFilters, emptyFilters, formatDateBR, formatMonthLong, formatMonthShort, isMonth, type ColumnFilters, type InvoiceRow, type ItemType, type OccurrenceRow, type OverdueSummary } from '@ff/shared';
import { Icon } from '../components/Icon';
import { Button, EmptyState, IconButton, Loading, Notice, brl, errorText } from '../components/ui';
import { useIsMobile } from '../lib/hooks';
import { useInvoices, useMonths, useOccurrences, useSummary } from '../lib/queries';
import { EditOccurrenceModal } from './EditOccurrenceModal';
import { InvoicesBlock } from './InvoicesBlock';
import { ItemFormModal } from './ItemFormModal';
import { OccurrenceList, OccurrenceTable } from './OccurrenceTable';
import { PayModal } from './PayModal';
import { SummaryCards } from './SummaryCards';
import { FiltersPanel } from './TableFilters';

/**
 * Visão do mês (etapas 3, 5 e 6). Estado na URL para links de email e para o
 * botão voltar: ?mes=2026-11&aba=entradas.
 */
export function MonthPage({ walletId }: { walletId: string }) {
  const [params, setParams] = useSearchParams();
  const months = useMonths(walletId);
  const mobile = useIsMobile();
  // Abaixo de 1024px a tabela de 10 colunas não cabe: vira lista de cards.
  const compact = useIsMobile('(max-width: 1023px)');
  const current = months.data?.currentMonth ?? '';
  const requested = params.get('mes') ?? '';
  const month = isMonth(requested) ? requested : current;
  const type: ItemType = params.get('aba') === 'entradas' ? 'income' : 'expense';
  const [recurring, setRecurring] = useState(false);
  const [onlyOpen, setOnlyOpen] = useState(false);
  // Filtros por coluna (no navegador): continuam ao trocar de mês; trocar de aba limpa (ADR-0009).
  const [filters, setFilters] = useState<ColumnFilters>(emptyFilters);
  const [panel, setPanel] = useState(false);
  useEffect(() => setFilters(emptyFilters()), [type]);

  const occ = useOccurrences(walletId, { month, type, recurring, onlyOpen });
  const summary = useSummary(walletId, month);
  const invoices = useInvoices(walletId, month);

  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<OccurrenceRow | null>(null);
  const [editing, setEditing] = useState<OccurrenceRow | null>(null);

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v === null) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: k === 'aba' });
  };
  const range = months.data;
  const canPrev = !!range && month > range.firstMonth;
  const canNext = !!range && month < range.lastMonth;
  const isFuture = !!current && month > current;

  const invoiceRows: InvoiceRow[] = useMemo(() => (invoices.data ?? []).filter((i) => i.itemCount > 0 || i.paidCents > 0 || i.totalCents > 0), [invoices.data]);

  const rows = useMemo(() => occ.data ?? [], [occ.data]);
  const filtered = useMemo(() => applyFilters(rows, filters), [rows, filters]);
  const activeCount = activeColumns(filters).length;
  if (!month) return <Loading />;
  const typeLabel = type === 'expense' ? 'despesa' : 'entrada';

  return (
    <div className="app-content">
      <div className="app-pagehead">
        <div>
          <p className="ff-caption app-m0">Visão do mês</p>
          <h1 className="app-pagehead__title">{formatMonthLong(month)}</h1>
        </div>
        {/* O atalho fica à esquerda: aparecendo ou não, o seletor de mês não sai do lugar. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {month !== current && (
            <Button variant="ghost" size="sm" onClick={() => setParam('mes', null)}>
              Voltar para o mês atual
            </Button>
          )}
          <div className="ff-month" role="group" aria-label="Mês exibido">
            <IconButton icon="left" label="Mês anterior" disabled={!canPrev} onClick={() => setParam('mes', addMonths(month, -1))} />
            <span className="ff-month__label" aria-live="polite">
              {formatMonthLong(month)}
            </span>
            <IconButton icon="right" label="Próximo mês" disabled={!canNext} onClick={() => setParam('mes', addMonths(month, 1))} />
          </div>
        </div>
      </div>

      {isFuture && <Notice>Mês futuro: os valores são o que já está previsto (parcelas e recorrentes) e podem mudar.</Notice>}

      <SummaryCards summary={summary.data} onSeeType={(t) => setParam('aba', t === 'income' ? 'entradas' : null)} />

      {type === 'expense' && invoiceRows.length > 0 && <InvoicesBlock walletId={walletId} month={month} invoices={invoiceRows} />}

      {summary.data?.overdue && <OverdueNotice overdue={summary.data.overdue} month={month} onSee={(m) => setParams(new URLSearchParams({ mes: m }))} />}

      <div className="app-toolbar">
        <div className="app-toolbar__left">
          <div className="ff-tabs" role="tablist" aria-label="Tipo de lançamento">
            <button type="button" className="ff-tab" role="tab" aria-selected={type === 'expense'} onClick={() => setParam('aba', null)}>
              Despesas
            </button>
            <button type="button" className="ff-tab" role="tab" aria-selected={type === 'income'} onClick={() => setParam('aba', 'entradas')}>
              Entradas
            </button>
          </div>
          <button type="button" className="ff-chip" aria-pressed={recurring} onClick={() => setRecurring((v) => !v)}>
            <Icon name="repeat" />
            Apenas recorrentes e parceladas
          </button>
          <button type="button" className="ff-chip" aria-pressed={onlyOpen} onClick={() => setOnlyOpen((v) => !v)}>
            <Icon name="clock" />
            {type === 'expense' ? 'Só a pagar' : 'Só a receber'}
          </button>
          {compact && (
            <button type="button" className="ff-chip" aria-pressed={activeCount > 0} aria-haspopup="dialog" onClick={() => setPanel(true)}>
              <Icon name="filter" />
              {activeCount ? `Filtros (${activeCount})` : 'Filtros'}
            </button>
          )}
          {activeCount > 0 && (
            <Button variant="ghost" size="sm" icon="x" onClick={() => setFilters(emptyFilters())}>
              Limpar filtros
            </Button>
          )}
        </div>
        {!mobile && (
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
            Adicionar {typeLabel}
          </Button>
        )}
      </div>

      {occ.isError ? (
        <Notice tone="danger">{errorText(occ.error)}</Notice>
      ) : occ.isPending ? (
        <Loading />
      ) : rows.length === 0 ? (
        <EmptyState
          title={recurring || onlyOpen ? 'Nada com esse filtro' : `Nenhuma ${typeLabel} neste mês`}
          action={
            !recurring && !onlyOpen ? (
              <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
                Adicionar {typeLabel}
              </Button>
            ) : undefined
          }
        >
          {recurring || onlyOpen ? 'Tire o filtro para ver todos os lançamentos.' : 'Os lançamentos aparecem aqui assim que você adicionar.'}
        </EmptyState>
      ) : filtered.length === 0 && compact ? (
        <EmptyState title="Nada com esse filtro">Tire o filtro para ver todos os lançamentos.</EmptyState>
      ) : compact ? (
        <OccurrenceList walletId={walletId} rows={filtered} onPay={setPaying} onOpen={setEditing} />
      ) : (
        <>
          {/* A tabela fica com os cabeçalhos (e os filtros) mesmo sem linhas. */}
          <OccurrenceTable walletId={walletId} rows={filtered} onPay={setPaying} onOpen={setEditing} filters={filters} onFilters={setFilters} optionRows={rows} />
          {filtered.length === 0 && <EmptyState title="Nada com esse filtro">Tire o filtro para ver todos os lançamentos.</EmptyState>}
        </>
      )}
      {panel && <FiltersPanel type={type} rows={rows} filters={filters} onChange={setFilters} onClose={() => setPanel(false)} />}

      {mobile && (
        <Button variant="primary" className="ff-fab" aria-label={`Adicionar ${typeLabel}`} onClick={() => setCreating(true)}>
          <Icon name="plus" />
        </Button>
      )}

      {creating && <ItemFormModal walletId={walletId} type={type} month={month} currentMonth={current} onClose={() => setCreating(false)} />}
      {paying && <PayModal walletId={walletId} row={paying} rows={rows} onClose={() => setPaying(null)} />}
      {editing && (
        <EditOccurrenceModal
          walletId={walletId}
          row={editing}
          onClose={() => setEditing(null)}
          onPay={() => {
            setPaying(editing);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * Aviso no mês atual (ADR-0004): o que está em aberto de meses anteriores fica no mês dele e não
 * soma nos cards; aqui só aparece o resumo, com o link para o mês.
 */
function OverdueNotice({ overdue: o, month, onSee }: { overdue: OverdueSummary; month: string; onSee: (month: string) => void }) {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts: string[] = [];
  if (o.expense.count) parts.push(`${plural(o.expense.count, 'despesa atrasada', 'despesas atrasadas')} (${brl(o.expense.cents)})`);
  if (o.income.count) parts.push(`${plural(o.income.count, 'entrada a receber atrasada', 'entradas a receber atrasadas')} (${brl(o.income.cents)})`);
  if (o.lateInvoices.count) parts.push(`${plural(o.lateInvoices.count, 'fatura atrasada', 'faturas atrasadas')} (${brl(o.lateInvoices.cents)})`);
  if (o.upcomingInvoices.count)
    parts.push(
      `${plural(o.upcomingInvoices.count, 'fatura de meses anteriores a vencer', 'faturas de meses anteriores a vencer')} (${brl(o.upcomingInvoices.cents)}${
        o.upcomingInvoices.nextDueDate ? `, vence ${formatDateBR(o.upcomingInvoices.nextDueDate, true)}` : ''
      })`,
    );
  if (!parts.length) return null;
  const target = o.oldestMonth ?? addMonths(month, -1);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}` : parts[0];
  return (
    <Notice tone={o.expense.count || o.income.count || o.lateInvoices.count ? 'danger' : 'info'}>
      De meses anteriores: {list}. Não entram nos valores deste mês.{' '}
      <button type="button" className="app-linklike app-notice-link" onClick={() => onSee(target)}>
        Ver {formatMonthShort(target, true)}
      </button>
    </Notice>
  );
}
