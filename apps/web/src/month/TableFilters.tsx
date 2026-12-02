import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  activeColumns,
  emptyFilters,
  optionsFor,
  type ColumnFilters,
  type FilterColumn,
  type ItemType,
  type OccurrenceRow,
  type OptionColumn,
  type RangeColumn,
  type TextColumn,
} from '@ff/shared';
import { Icon } from '../components/Icon';
import { Button, Field, Modal, MoneyInput } from '../components/ui';

/**
 * Filtros por coluna da tabela do mês (ADR-0009): o botão do cabeçalho, o popover (num portal,
 * para não ser cortado pela rolagem da tabela) e o painel do celular. A regra fica em
 * `packages/shared/src/table-filters.ts`.
 */

const TEXT: TextColumn[] = ['service', 'note'];
const RANGE: RangeColumn[] = ['purchase', 'value', 'due', 'paid'];
const kindOf = (c: FilterColumn) => (TEXT.includes(c as TextColumn) ? 'text' : RANGE.includes(c as RangeColumn) ? 'range' : 'options');

/** Ordem das colunas no painel do celular. */
export const ALL_COLUMNS: FilterColumn[] = ['purchase', 'service', 'category', 'person', 'installment', 'value', 'due', 'method', 'account', 'paid', 'status', 'note'];

export function columnLabel(c: FilterColumn, type: ItemType): string {
  const income = type === 'income';
  return {
    purchase: income ? 'Data' : 'Data da compra',
    service: income ? 'Descrição' : 'Serviço',
    note: 'Observação',
    category: 'Categoria',
    person: 'Responsável',
    installment: 'Parcela',
    method: 'Método',
    account: 'Banco',
    status: 'Status',
    value: 'Valor',
    due: income ? 'Data p/ recebimento' : 'Data p/ pagamento',
    paid: income ? 'Data do recebimento' : 'Data do pagamento',
  }[c];
}

/** Limpa as colunas indicadas (o "Limpar" do popover). */
export function clearColumns(f: ColumnFilters, cols: FilterColumn[]): ColumnFilters {
  const next: ColumnFilters = { text: { ...f.text }, options: { ...f.options }, range: { ...f.range } };
  for (const c of cols) {
    delete next.text[c as TextColumn];
    delete next.options[c as OptionColumn];
    delete next.range[c as RangeColumn];
  }
  return next;
}

interface SectionProps {
  column: FilterColumn;
  type: ItemType;
  rows: OccurrenceRow[];
  filters: ColumnFilters;
  onChange: (f: ColumnFilters) => void;
  /** Mostra o nome da coluna (popover com mais de uma seção e painel do celular). */
  titled: boolean;
  idPrefix: string;
}

/** O campo de uma coluna: texto, opções ou faixa. */
export function FilterSection({ column, type, rows, filters, onChange, titled, idPrefix }: SectionProps) {
  const label = columnLabel(column, type);
  const id = `${idPrefix}-${column}`;
  const kind = kindOf(column);
  const title = titled ? <p className="app-filter__title">{label}</p> : null;

  if (kind === 'text') {
    const c = column as TextColumn;
    return (
      <div className="app-filter__section">
        <Field label={titled ? label : `${label} contém`} htmlFor={id}>
          <input
            id={id}
            className="ff-input"
            value={filters.text[c] ?? ''}
            placeholder="Contém…"
            onChange={(ev) => onChange({ ...filters, text: { ...filters.text, [c]: ev.target.value } })}
          />
        </Field>
      </div>
    );
  }

  if (kind === 'options') {
    const c = column as OptionColumn;
    const selected = filters.options[c] ?? [];
    const options = optionsFor(rows, c, selected);
    const toggle = (value: string, on: boolean) => {
      const next = on ? [...selected, value] : selected.filter((v) => v !== value);
      onChange({ ...filters, options: { ...filters.options, [c]: next } });
    };
    const plain = options.filter((o) => !o.group);
    const payees = options.filter((o) => o.group === 'payee');
    const box = (o: { value: string; label: string }) => (
      <label key={o.value} className="app-checkbox app-filter__option">
        <input type="checkbox" checked={selected.includes(o.value)} onChange={(ev) => toggle(o.value, ev.target.checked)} />
        {o.label}
      </label>
    );
    return (
      <div className="app-filter__section" role="group" aria-label={label}>
        {title}
        {options.length === 0 ? (
          <p className="ff-caption app-m0">Nada neste mês.</p>
        ) : (
          <div className="app-filter__options">
            {plain.map(box)}
            {payees.length > 0 && <p className="app-filter__group">Pagar a</p>}
            {payees.map(box)}
          </div>
        )}
      </div>
    );
  }

  const c = column as RangeColumn;
  if (c === 'value') {
    const r = filters.range.value ?? {};
    const set = (patch: { from?: number | null; to?: number | null }) => onChange({ ...filters, range: { ...filters.range, value: { ...r, ...patch } } });
    return (
      <div className="app-filter__section" role="group" aria-label={label}>
        {title}
        <div className="app-filter__range">
          <Field label="De" htmlFor={`${id}-from`}>
            <MoneyInput id={`${id}-from`} value={r.from ?? null} onChange={(from) => set({ from })} />
          </Field>
          <Field label="Até" htmlFor={`${id}-to`}>
            <MoneyInput id={`${id}-to`} value={r.to ?? null} onChange={(to) => set({ to })} />
          </Field>
        </div>
      </div>
    );
  }
  const r = filters.range[c] ?? {};
  const set = (patch: { from?: string | null; to?: string | null }) => onChange({ ...filters, range: { ...filters.range, [c]: { ...r, ...patch } } });
  return (
    <div className="app-filter__section" role="group" aria-label={label}>
      {title}
      <div className="app-filter__range">
        <Field label="De" htmlFor={`${id}-from`}>
          <input id={`${id}-from`} type="date" className="ff-input ff-num" value={r.from ?? ''} onChange={(ev) => set({ from: ev.target.value || null })} />
        </Field>
        <Field label="Até" htmlFor={`${id}-to`}>
          <input id={`${id}-to`} type="date" className="ff-input ff-num" value={r.to ?? ''} onChange={(ev) => set({ to: ev.target.value || null })} />
        </Field>
      </div>
    </div>
  );
}

/**
 * Botão de filtro no cabeçalho de uma coluna. As `columns` são as seções do popover (abaixo de
 * 1280px, a coluna leva também as que saíram da tabela).
 */
export function ColumnFilterButton({
  label,
  columns,
  type,
  rows,
  filters,
  onChange,
}: {
  label: string;
  columns: FilterColumn[];
  type: ItemType;
  rows: OccurrenceRow[];
  filters: ColumnFilters;
  onChange: (f: ColumnFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const active = activeColumns(filters).some((c) => columns.includes(c));
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`ff-icon-btn app-filter-btn${active ? ' is-active' : ''}`}
        aria-label={`Filtrar ${label}`}
        title={`Filtrar ${label}`}
        aria-pressed={active}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="filter" />
      </button>
      {open && (
        <FilterPopover anchor={btn} label={label} onClose={() => setOpen(false)} onClear={() => onChange(clearColumns(filters, columns))}>
          {columns.map((c) => (
            <FilterSection key={c} column={c} type={type} rows={rows} filters={filters} onChange={onChange} titled={columns.length > 1 || kindOf(c) !== 'text'} idPrefix="flt" />
          ))}
        </FilterPopover>
      )}
    </>
  );
}

/** Popover num portal, posicionado pelo botão. Fecha com Esc e clique fora; o foco volta ao botão. */
function FilterPopover({ anchor, label, onClose, onClear, children }: { anchor: React.RefObject<HTMLButtonElement | null>; label: string; onClose: () => void; onClear: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const el = ref.current;
      if (!a || !el) return;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const left = Math.min(Math.max(8, a.right - w), window.innerWidth - w - 8);
      // Abaixo do botão; se não couber, acima.
      const below = a.bottom + 6;
      const top = below + h > window.innerHeight - 8 && a.top - h - 6 > 8 ? a.top - h - 6 : below;
      setPos({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor]);

  useEffect(() => {
    const opener = anchor.current;
    ref.current?.querySelector<HTMLElement>('input, button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || opener?.contains(t)) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      opener?.focus();
    };
  }, [anchor, onClose]);

  return createPortal(
    <div ref={ref} className="app-filter-pop" role="dialog" aria-label={`Filtrar ${label}`} style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden', top: 0, left: 0 }}>
      {children}
      <div className="app-filter-pop__foot">
        <Button variant="ghost" size="sm" onClick={onClear}>
          Limpar
        </Button>
        <Button variant="secondary" size="sm" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </div>,
    document.body,
  );
}

/** Painel do celular (lista de cards): todos os campos, na ordem das colunas. */
export function FiltersPanel({ type, rows, filters, onChange, onClose }: { type: ItemType; rows: OccurrenceRow[]; filters: ColumnFilters; onChange: (f: ColumnFilters) => void; onClose: () => void }) {
  return (
    <Modal
      title="Filtros"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={() => onChange(emptyFilters())}>
            Limpar filtros
          </Button>
          <Button variant="primary" onClick={onClose}>
            Ver resultados
          </Button>
        </>
      }
    >
      <div className="app-filter-panel">
        {ALL_COLUMNS.map((c) => (
          <FilterSection key={c} column={c} type={type} rows={rows} filters={filters} onChange={onChange} titled idPrefix="pnl" />
        ))}
      </div>
    </Modal>
  );
}
