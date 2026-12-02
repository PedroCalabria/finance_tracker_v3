import { useEffect } from 'react';
import { INCOME_METHODS, METHOD_LABEL, type IncomeMethod, type ItemShare, type Person, type ReimbursementRef } from '@ff/shared';
import { Button, Field, IconButton, MoneyInput, PersonSelect, brl } from '../components/ui';
import { useUnlinkedIncomes } from '../lib/queries';

/** Uma parte no formulário: o reembolso que existe, uma entrada a vincular ou uma entrada nova. */
export interface ShareDraft {
  key: string;
  reimbursementId?: string;
  personId: string;
  /** "+ Nova pessoa": o nome digitado (criada ao salvar). */
  newName: string | null;
  amount: number | null;
  method: IncomeMethod;
  /** "Vincular entrada existente": a entrada escolhida e o valor dela. */
  link: { id: string; amountCents: number } | null;
  linking: boolean;
  hasReceipts: boolean;
}

let seq = 0;
export const newShare = (amount: number | null = null): ShareDraft => ({
  key: `s${++seq}`,
  personId: '',
  newName: null,
  amount,
  method: 'pix',
  link: null,
  linking: false,
  hasReceipts: false,
});

export const shareFromRef = (r: ReimbursementRef): ShareDraft => ({
  key: r.id,
  reimbursementId: r.id,
  personId: r.person?.id ?? '',
  newName: null,
  amount: r.amountCents,
  method: r.method,
  link: null,
  linking: false,
  hasReceipts: r.hasReceipts,
});

/** Valor da parte na conta da divisão: a vinculada vale o que a entrada vale. */
export const shareAmount = (s: ShareDraft) => (s.link ? s.link.amountCents : (s.amount ?? 0));

/** Erros do formulário, iguais aos da API (campo `shares`). */
export function shareError(mode: 'third_party' | 'split', shares: ShareDraft[], totalCents: number | null): string | null {
  if (!shares.length) return mode === 'split' ? 'Adicione pelo menos uma pessoa.' : 'Escolha a pessoa.';
  if (shares.some((s) => !s.personId && !s.newName?.trim())) return 'Escolha a pessoa.';
  if (mode === 'split' && shares.some((s) => !s.link && !s.amount)) return 'Informe o valor de cada parte.';
  const ids = shares.map((s) => s.personId || `new:${s.newName?.trim().toLowerCase()}`);
  if (new Set(ids).size !== ids.length) return 'Essa pessoa já tem uma parte.';
  if (mode === 'split' && totalCents != null && shares.reduce((t, s) => t + shareAmount(s), 0) > totalCents) return 'As partes somam mais que o valor da despesa.';
  if (shares.some((s) => s.linking && !s.link)) return 'Escolha a entrada a vincular.';
  return null;
}

/** O que vai para a API (as pessoas novas já criadas, com id). */
export function toApiShares(mode: 'third_party' | 'split', shares: ShareDraft[], totalCents: number): ItemShare[] {
  return shares.map((s) => ({
    reimbursementId: s.reimbursementId,
    linkIncomeId: s.link?.id,
    personId: s.personId,
    amountCents: mode === 'third_party' ? totalCents : shareAmount(s),
    method: s.method,
  }));
}

/**
 * Partes de "Gasto de outra pessoa" (uma, pelo total) e de "Dividir gasto" (várias, com valor e
 * método), ADR-0004. Enquanto ninguém mexe nos valores, a divisão sugere partes iguais com você.
 */
export function ShareList({
  walletId,
  mode,
  people,
  shares,
  onChange,
  totalCents,
  error,
  suggest,
  onSuggestOff,
  unit,
  currentPeople,
}: {
  walletId: string;
  mode: 'third_party' | 'split';
  people: Person[];
  shares: ShareDraft[];
  onChange: (next: ShareDraft[]) => void;
  totalCents: number | null;
  error?: string | null;
  /** Divisão igual ainda valendo (nenhum valor editado). */
  suggest: boolean;
  onSuggestOff: () => void;
  /** "do total" (parcelada) ou "por mês" (recorrente). */
  unit: string;
  /** Pessoas atuais das partes (continuam na lista mesmo arquivadas). */
  currentPeople: Array<{ id: string; name: string }>;
}) {
  const split = mode === 'split';
  // Divisão igual: total ÷ (partes + você).
  useEffect(() => {
    if (!split || !suggest || totalCents == null) return;
    const each = Math.floor(totalCents / (shares.length + 1));
    if (shares.some((s) => !s.link && s.amount !== each)) onChange(shares.map((s) => (s.link ? s : { ...s, amount: each })));
  }, [split, suggest, totalCents, shares, onChange]);

  const set = (key: string, patch: Partial<ShareDraft>) => onChange(shares.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  const mine = totalCents == null ? null : totalCents - shares.reduce((t, s) => t + shareAmount(s), 0);

  return (
    <div className="app-shares">
      {shares.map((s, i) => (
        <ShareRow
          key={s.key}
          walletId={walletId}
          index={i}
          split={split}
          share={s}
          people={people}
          current={currentPeople.find((p) => p.id === s.personId) ?? null}
          unit={unit}
          onChange={(patch) => set(s.key, patch)}
          onAmount={(amount) => {
            onSuggestOff();
            set(s.key, { amount });
          }}
          onRemove={split && shares.length > 1 ? () => onChange(shares.filter((x) => x.key !== s.key)) : undefined}
        />
      ))}
      {split && (
        <div className="app-shares__foot">
          <Button variant="ghost" size="sm" icon="plus" onClick={() => onChange([...shares, newShare()])}>
            Adicionar pessoa
          </Button>
          {mine != null && (
            <p className="ff-caption app-m0" aria-live="polite">
              Sua parte: <strong className="ff-num">{brl(Math.max(0, mine))}</strong>
            </p>
          )}
        </div>
      )}
      {error && (
        <p className="ff-field__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function ShareRow({
  walletId,
  index,
  split,
  share: s,
  people,
  current,
  unit,
  onChange,
  onAmount,
  onRemove,
}: {
  walletId: string;
  index: number;
  split: boolean;
  share: ShareDraft;
  people: Person[];
  current: { id: string; name: string } | null;
  unit: string;
  onChange: (patch: Partial<ShareDraft>) => void;
  onAmount: (cents: number | null) => void;
  onRemove?: () => void;
}) {
  const id = `share-${index}`;
  // Vincular só vale para uma parte nova de uma pessoa já cadastrada.
  const canLink = !s.reimbursementId && !!s.personId && s.newName === null;
  const unlinked = useUnlinkedIncomes(walletId, canLink && s.linking ? s.personId : null);
  return (
    <fieldset className="app-share">
      <legend className="app-sr">{split ? `Parte ${index + 1}` : 'Pessoa'}</legend>
      <div className={split ? 'app-share__grid' : 'app-share__grid app-share__grid--one'}>
        <Field label="Pessoa" htmlFor={`${id}-person`}>
          <PersonSelect
            id={`${id}-person`}
            people={people}
            value={s.personId}
            onChange={(personId) => onChange({ personId, link: null })}
            newName={s.newName}
            onNewName={(newName) => onChange({ newName, link: null, linking: false })}
            allowMe={false}
            current={current}
          />
        </Field>
        {split && (
          <Field label={`Valor (${unit})`} htmlFor={`${id}-amount`}>
            {s.link ? <input id={`${id}-amount`} className="ff-input ff-num" value={brl(s.link.amountCents)} readOnly /> : <MoneyInput id={`${id}-amount`} value={s.amount} onChange={onAmount} />}
          </Field>
        )}
        <Field label="Método" htmlFor={`${id}-method`}>
          <select id={`${id}-method`} className="ff-select" value={s.method} onChange={(ev) => onChange({ method: ev.target.value as IncomeMethod })} disabled={!!s.link}>
            {INCOME_METHODS.map((m) => (
              <option key={m} value={m}>
                {METHOD_LABEL[m]}
              </option>
            ))}
          </select>
        </Field>
        {onRemove && (
          <div className="app-share__remove">
            <IconButton icon="trash" label={s.hasReceipts ? 'Já tem recebimento: desfaça antes de remover' : 'Remover esta parte'} onClick={onRemove} disabled={s.hasReceipts} />
          </div>
        )}
      </div>
      {s.hasReceipts && <p className="ff-caption app-m0">Já tem recebimento.</p>}
      {canLink && (
        <label className="app-checkbox">
          <input type="checkbox" checked={s.linking} onChange={(ev) => onChange({ linking: ev.target.checked, link: null })} />
          Vincular entrada existente
        </label>
      )}
      {canLink && s.linking && (
        <Field label="Entrada sem vínculo desta pessoa" htmlFor={`${id}-link`} hint={unlinked.data && !unlinked.data.length ? 'Essa pessoa não tem entradas sem vínculo.' : 'O valor e os recebimentos da entrada não mudam.'}>
          <select
            id={`${id}-link`}
            className="ff-select"
            value={s.link?.id ?? ''}
            onChange={(ev) => {
              const inc = unlinked.data?.find((u) => u.id === ev.target.value);
              onChange({ link: inc ? { id: inc.id, amountCents: inc.amountCents } : null });
            }}
          >
            <option value="">Escolha a entrada</option>
            {(unlinked.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.description} · {u.installmentLabel} · {brl(u.amountCents)}
              </option>
            ))}
          </select>
        </Field>
      )}
    </fieldset>
  );
}
