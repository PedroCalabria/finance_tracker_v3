import { useState } from 'react';
import type { ItemDetail, OccurrenceRow } from '@ff/shared';
import { Icon, type IconName } from '../components/Icon';
import { Button, Loading, Modal, Notice, StatusBadge, brl, errorText, rowBadge } from '../components/ui';
import { api } from '../lib/api';
import { useItem, walletUrl } from '../lib/queries';

/**
 * Selos de vínculo com terceiros numa linha do mês (ADR-0004, ADR-0009): o reembolso do mês na
 * despesa (abre as partes), a despesa de origem na entrada, "Sem reembolso" e "Pagar a".
 */
export function LinkBadges({ walletId, row, onOpen }: { walletId: string; row: OccurrenceRow; onOpen: (r: OccurrenceRow) => void }) {
  const [parts, setParts] = useState(false);
  const [busy, setBusy] = useState(false);
  const s = row.reimbursementStatus;
  if (!s && !row.reimburses && !row.missingReimbursement && !row.payee) return null;

  // "Reembolso de …": abre a despesa no mesmo mês do gasto (ou a primeira ocorrência).
  async function openExpense(itemId: string) {
    setBusy(true);
    try {
      const d = await api.get<ItemDetail>(`${walletUrl(walletId)}/items/${itemId}`);
      const o = d.occurrences.find((x) => x.chargeMonth === row.chargeMonth) ?? d.occurrences[0];
      if (o) onOpen(o);
    } finally {
      setBusy(false);
    }
  }

  const status = s ? reimbursementLabel(s) : null;
  return (
    <>
      {status && (
        <BadgeButton tone={status.tone} icon={status.icon} label={status.text} title="Ver os reembolsos deste mês" onClick={() => setParts(true)} />
      )}
      {row.reimburses && (
        <BadgeButton tone="neutral" icon="arrow" label={`Reembolso de ${row.reimburses.description}`} title="Abrir a despesa" disabled={busy} onClick={() => void openExpense(row.reimburses!.itemId)} />
      )}
      {row.missingReimbursement && <BadgeButton tone="late" icon="alert" label="Sem reembolso" title="Abrir para criar ou vincular o reembolso" onClick={() => onOpen(row)} />}
      {row.payee && (
        <span className="ff-badge ff-badge--neutral">
          <Icon name="out" />
          Pagar a {row.payee.name}
        </span>
      )}
      {parts && (
        <ReimbursementsModal
          walletId={walletId}
          row={row}
          onClose={() => setParts(false)}
          onOpen={(r) => {
            setParts(false);
            onOpen(r);
          }}
        />
      )}
    </>
  );
}

export function reimbursementLabel(s: NonNullable<OccurrenceRow['reimbursementStatus']>): { tone: 'paid' | 'partial' | 'pending'; icon: IconName; text: string } {
  if (s.receivedCents <= 0) return { tone: 'pending', icon: 'clock', text: `A receber ${brl(s.expectedCents)}` };
  if (s.receivedCents >= s.expectedCents) return { tone: 'paid', icon: 'check', text: 'Recebido' };
  return { tone: 'partial', icon: 'half', text: `Recebido ${brl(s.receivedCents)} de ${brl(s.expectedCents)}` };
}

function BadgeButton({ tone, icon, label, title, onClick, disabled }: { tone: string; icon: IconName; label: string; title: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className={`ff-badge ff-badge--${tone} app-badge-btn`}
      title={title}
      disabled={disabled}
      onClick={(ev) => {
        ev.stopPropagation();
        onClick();
      }}
    >
      <Icon name={icon} />
      {label}
    </button>
  );
}

/** As partes do mês de uma despesa com reembolsos: pessoa, valor, status e "Abrir". */
function ReimbursementsModal({ walletId, row, onClose, onOpen }: { walletId: string; row: OccurrenceRow; onClose: () => void; onOpen: (r: OccurrenceRow) => void }) {
  const expense = useItem(walletId, row.itemId);
  const refs = expense.data?.reimbursements ?? [];
  return (
    <Modal title="Reembolsos" subtitle={`${row.description} · ${row.installmentLabel}`} onClose={onClose}>
      {expense.isPending ? (
        <Loading />
      ) : expense.isError ? (
        <Notice tone="danger">{errorText(expense.error)}</Notice>
      ) : (
        <ul className="app-parts">
          {refs.map((r) => (
            <PartRow key={r.id} walletId={walletId} incomeId={r.id} name={r.person?.name ?? r.description} fallbackCents={r.amountCents} row={row} expenseForm={expense.data!.form} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </Modal>
  );
}

/** Uma parte: a ocorrência do reembolso que corresponde à linha da despesa (mesma parcela, mesmo mês ou a única). */
function PartRow({
  walletId,
  incomeId,
  name,
  fallbackCents,
  row,
  expenseForm,
  onOpen,
}: {
  walletId: string;
  incomeId: string;
  name: string;
  fallbackCents: number;
  row: OccurrenceRow;
  expenseForm: ItemDetail['form'];
  onOpen: (r: OccurrenceRow) => void;
}) {
  const income = useItem(walletId, incomeId);
  const d = income.data;
  const occ = d
    ? expenseForm === 'installment' && d.form === 'installment'
      ? d.occurrences.find((o) => o.installmentNumber === row.installmentNumber)
      : expenseForm === 'single' && d.form === 'single'
        ? d.occurrences[0]
        : d.occurrences.find((o) => o.chargeMonth === row.chargeMonth)
    : undefined;
  const b = occ ? rowBadge(occ) : null;
  return (
    <li className="app-parts__row">
      <span className="app-parts__who">{name}</span>
      <span className="ff-num">{brl(occ?.expectedCents ?? fallbackCents)}</span>
      <span>{b ? <StatusBadge status={b.status} label={occ!.projected ? 'Previsto' : b.label} /> : income.isPending ? null : <span className="ff-caption">Previsto</span>}</span>
      <Button size="sm" variant="ghost" disabled={!occ} onClick={() => occ && onOpen(occ)}>
        Abrir
      </Button>
    </li>
  );
}
