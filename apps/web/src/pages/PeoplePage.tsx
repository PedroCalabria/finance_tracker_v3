import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addMonths, formatMonthLong, formatMonthShort, type Month, type PersonBalance, type PersonBalanceLine, type PersonMonth, type PersonMonthLine } from '@ff/shared';
import { Icon } from '../components/Icon';
import { Button, EmptyState, IconButton, Loading, Modal, Notice, Segmented, StatusBadge, brl, errorText } from '../components/ui';
import { useMonths, usePeopleBalances, usePersonMonth } from '../lib/queries';

/**
 * Tela Pessoas (ADR-0004, ADR-0009): por pessoa, o que ela te deve (entradas dela a receber) e o
 * que você deve a ela ("Pagar a"), separando o vencido até este mês do previsto. Os cards têm a
 * mesma altura; os lançamentos abrem num modal com duas visões: "Por mês" (os itens do mês do
 * gasto, o total de cada lado e o saldo compensado) e "Tudo em aberto" (agrupado por mês). Cada
 * lançamento leva ao mês dele. O cadastro de pessoas fica em Categorias.
 */
type View = 'month' | 'open';

export function PeoplePage({ walletId }: { walletId: string }) {
  const balances = usePeopleBalances(walletId);
  const [opened, setOpened] = useState<{ personId: string; view: View } | null>(null);
  const openedBalance = opened && balances.data?.find((b) => b.person.id === opened.personId);
  // Estável: o Modal refaz o foco quando onClose muda.
  const close = useCallback(() => setOpened(null), []);
  return (
    <div className="app-content">
      <div className="app-pagehead">
        <h1 className="app-pagehead__title">Pessoas</h1>
      </div>
      {balances.isPending ? (
        <Loading />
      ) : balances.isError ? (
        <Notice tone="danger">{errorText(balances.error)}</Notice>
      ) : !balances.data.length ? (
        <EmptyState title="Ninguém te deve nada, e você não deve a ninguém.">
          Reembolsos a receber e valores a passar para outras pessoas aparecem aqui.
        </EmptyState>
      ) : (
        <div className="app-people">
          {balances.data.map((b) => (
            <PersonCard key={b.person.id} b={b} onOpen={(view) => setOpened({ personId: b.person.id, view })} />
          ))}
        </div>
      )}
      {opened && openedBalance && <PersonModal walletId={walletId} b={openedBalance} initialView={opened.view} onClose={close} />}
    </div>
  );
}

function PersonCard({ b, onOpen }: { b: PersonBalance; onOpen: (view: View) => void }) {
  const nameId = `pessoa-${b.person.id}-name`;
  return (
    <section className="ff-card app-person" aria-labelledby={nameId}>
      <header className="ff-card__header">
        <h2 className="ff-card__title" id={nameId}>
          {b.person.name}
          {b.person.archived && <span className="ff-caption app-person__archived"> (removida)</span>}
        </h2>
      </header>
      <div className="app-person__body">
        <dl className="app-person__totals">
          <Total label="Te deve" due={b.owesMe.dueCents} upcoming={b.owesMe.upcomingCents} monthly={b.recurring.owesMeCents} tone="in" />
          <Total label="Você deve" due={b.iOwe.dueCents} upcoming={b.iOwe.upcomingCents} monthly={b.recurring.iOweCents} tone="out" />
        </dl>
        <div className="app-person__actions">
          {b.lines.length > 0 && (
            <button type="button" className="ff-link app-person__toggle" aria-haspopup="dialog" onClick={() => onOpen('open')}>
              Ver os lançamentos ({b.lines.length})
            </button>
          )}
          <button type="button" className="ff-link app-person__toggle" aria-haspopup="dialog" onClick={() => onOpen('month')}>
            <Icon name="calendar" />
            Por mês
          </button>
        </div>
      </div>
    </section>
  );
}

function Total({ label, due, upcoming, monthly, tone }: { label: string; due: number; upcoming: number; monthly: number; tone: 'in' | 'out' }) {
  return (
    <div className="app-person__total">
      <dt>{label}</dt>
      <dd>
        <span className={`app-person__value ff-num${tone === 'in' && due ? ' is-in' : ''}`}>{brl(due)}</span>
        <span className="ff-caption">até este mês</span>
        {upcoming > 0 && <span className="ff-caption">previsto {brl(upcoming)}</span>}
        {monthly > 0 && <span className="ff-caption">+ {brl(monthly)} por mês</span>}
      </dd>
    </div>
  );
}

function PersonModal({ walletId, b, initialView, onClose }: { walletId: string; b: PersonBalance; initialView: View; onClose: () => void }) {
  const months = useMonths(walletId);
  const [view, setView] = useState<View>(initialView);
  const [month, setMonth] = useState<Month | null>(null);
  const current = months.data?.currentMonth;
  const shown = month ?? current;
  const subtitle = [b.owesMe.dueCents ? `Te deve ${brl(b.owesMe.dueCents)}` : null, b.iOwe.dueCents ? `Você deve ${brl(b.iOwe.dueCents)}` : null].filter(Boolean).join(' · ');
  return (
    <Modal title={b.person.name} subtitle={subtitle ? `${subtitle} até este mês` : undefined} onClose={onClose} wide tall>
      <div className="app-personmodal">
        <Segmented
          label="Visão dos lançamentos"
          value={view}
          onChange={setView}
          options={[
            { value: 'month', label: 'Por mês' },
            { value: 'open', label: `Tudo em aberto (${b.lines.length})` },
          ]}
        />
        {view === 'open' ? (
          <OpenView
            b={b}
            onSeeMonth={(m) => {
              setMonth(m);
              setView('month');
            }}
          />
        ) : months.isError ? (
          <Notice tone="danger">{errorText(months.error)}</Notice>
        ) : !shown || !current ? (
          <Loading />
        ) : (
          <MonthView walletId={walletId} personId={b.person.id} name={b.person.name} month={shown} current={current} onMonth={setMonth} />
        )}
      </div>
    </Modal>
  );
}

/** "Por mês": navegação de mês, os totais de cada lado, o saldo compensado e os itens do mês. */
function MonthView({ walletId, personId, name, month, current, onMonth }: { walletId: string; personId: string; name: string; month: Month; current: Month; onMonth: (m: Month) => void }) {
  const q = usePersonMonth(walletId, personId, month);
  // Enquanto o mês novo carrega, o anterior fica na tela (esmaecido), sem pular o layout.
  const data = q.data;
  return (
    <>
      <div className="app-personmodal__nav">
        <div className="ff-month" role="group" aria-label="Mês exibido">
          <IconButton icon="left" label="Mês anterior" onClick={() => onMonth(addMonths(month, -1))} />
          <span className="ff-month__label" aria-live="polite">
            {formatMonthLong(month)}
          </span>
          <IconButton icon="right" label="Próximo mês" onClick={() => onMonth(addMonths(month, 1))} />
        </div>
        {month !== current && (
          <Button variant="ghost" size="sm" onClick={() => onMonth(current)}>
            Voltar para o mês atual
          </Button>
        )}
      </div>
      {q.isError ? (
        <Notice tone="danger">{errorText(q.error)}</Notice>
      ) : !data ? (
        <Loading />
      ) : (
        <div className={`app-personmodal__month${q.isPlaceholderData ? ' is-stale' : ''}`} aria-busy={q.isPlaceholderData}>
          <MonthTotals m={data} name={name} />
          {!data.lines.length ? (
            <p className="ff-caption app-m0">Nada com {name} em {formatMonthLong(month)}.</p>
          ) : (
            <>
              <MonthLines title="Te deve" lines={data.lines.filter((l) => l.type === 'income')} />
              <MonthLines title="Você deve" lines={data.lines.filter((l) => l.type === 'expense')} />
            </>
          )}
          {month > current && data.lines.length > 0 && <p className="ff-caption app-m0">Mês futuro: os valores são o que já está previsto e podem mudar.</p>}
        </div>
      )}
    </>
  );
}

function MonthTotals({ m, name }: { m: PersonMonth; name: string }) {
  const net = m.netCents;
  const sentence = !m.lines.length ? 'Nada neste mês' : net > 0 ? `${name} te passa` : net < 0 ? `Você passa para ${name}` : 'Tudo acertado';
  return (
    <dl className="app-personmodal__totals">
      <div className="app-person__total">
        <dt>Te deve</dt>
        <dd>
          <span className={`app-person__value ff-num${m.owesMe.remainingCents ? ' is-in' : ''}`}>{brl(m.owesMe.remainingCents)}</span>
          {m.owesMe.settledCents > 0 && <span className="ff-caption">recebido {brl(m.owesMe.settledCents)} de {brl(m.owesMe.totalCents)}</span>}
        </dd>
      </div>
      <div className="app-person__total">
        <dt>Você deve</dt>
        <dd>
          <span className="app-person__value ff-num">{brl(m.iOwe.remainingCents)}</span>
          {m.iOwe.settledCents > 0 && <span className="ff-caption">pago {brl(m.iOwe.settledCents)} de {brl(m.iOwe.totalCents)}</span>}
        </dd>
      </div>
      <div className="app-person__total app-personmodal__net">
        <dt>Saldo do mês</dt>
        <dd>
          <span className={`app-person__value ff-num${net > 0 ? ' is-in' : ''}`}>{brl(Math.abs(net))}</span>
          <span className="ff-caption">{sentence}</span>
        </dd>
      </div>
    </dl>
  );
}

function lineBadge(l: PersonMonthLine): { status: 'paid' | 'late' | 'partial'; label: string } | null {
  const income = l.type === 'income';
  if (l.remainingCents === 0) return { status: 'paid', label: income ? 'Recebido' : 'Pago' };
  if (l.late) return { status: 'late', label: 'Atrasado' };
  if (l.remainingCents < l.expectedCents) return { status: 'partial', label: `Parcial · faltam ${brl(l.remainingCents)}` };
  return null;
}

function MonthLines({ title, lines }: { title: string; lines: PersonMonthLine[] }) {
  if (!lines.length) return null;
  return (
    <div className="app-person__group">
      <h3 className="app-person__grouptitle">{title}</h3>
      <ul className="app-person__lines">
        {lines.map((l) => {
          const badge = lineBadge(l);
          return (
            <LineItem key={l.occurrenceId} l={l} meta={[l.installmentLabel, l.projected ? 'previsto' : null, linkText(l)]}>
              <span className="ff-num">{brl(l.expectedCents)}</span>
              {badge && <StatusBadge status={badge.status} label={badge.label} />}
            </LineItem>
          );
        })}
      </ul>
    </div>
  );
}

/** "Tudo em aberto": o que falta, agrupado pelo mês do gasto, com o saldo de cada mês. */
function OpenView({ b, onSeeMonth }: { b: PersonBalance; onSeeMonth: (m: Month) => void }) {
  if (!b.lines.length) return <p className="ff-caption app-m0">Nada em aberto com {b.person.name}.</p>;
  const groups = new Map<Month, PersonBalanceLine[]>();
  for (const l of b.lines) groups.set(l.month, [...(groups.get(l.month) ?? []), l]);
  return (
    <div className="app-personmodal__groups">
      {[...groups].map(([m, lines]) => {
        const net = lines.reduce((s, l) => s + (l.type === 'income' ? l.remainingCents : -l.remainingCents), 0);
        return (
          <section key={m} className="app-person__group" aria-label={formatMonthLong(m)}>
            <div className="app-personmodal__grouphead">
              <h3 className="app-person__grouptitle">{formatMonthShort(m, true)}</h3>
              <span className="ff-caption">
                {net >= 0 ? 'te deve' : 'você deve'} <span className="ff-num">{brl(Math.abs(net))}</span>
              </span>
              <button type="button" className="ff-link app-person__toggle" onClick={() => onSeeMonth(m)}>
                Ver o mês
              </button>
            </div>
            <ul className="app-person__lines">
              {lines.map((l) => (
                <LineItem key={l.occurrenceId} l={l} meta={[l.type === 'expense' ? 'Você deve' : null, l.installmentLabel, linkText(l)]}>
                  <span className="ff-num">
                    {l.type === 'expense' ? '− ' : ''}
                    {brl(l.remainingCents)}
                  </span>
                  {l.late && <StatusBadge status="late" label="Atrasado" />}
                </LineItem>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

const linkText = (l: PersonBalanceLine) => (l.type === 'income' ? (l.linkedExpense ? `Reembolso de ${l.linkedExpense.description}` : 'Sem despesa vinculada') : null);

/** Uma linha clicável: leva ao mês e à aba do lançamento (o modal fecha com a troca de página). */
function LineItem({ l, meta, children }: { l: PersonBalanceLine; meta: Array<string | null>; children: React.ReactNode }) {
  const navigate = useNavigate();
  return (
    <li>
      <button type="button" className="app-person__line" onClick={() => navigate(`/?mes=${l.month}&aba=${l.type === 'income' ? 'entradas' : 'despesas'}`)}>
        <span className="app-person__linemain">
          <strong>{l.description}</strong>
          <span className="ff-caption">{meta.filter(Boolean).join(' · ')}</span>
        </span>
        <span className="app-person__lineend">{children}</span>
      </button>
    </li>
  );
}
