import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatMonthShort, type PersonBalance, type PersonBalanceLine } from '@ff/shared';
import { Icon } from '../components/Icon';
import { EmptyState, Loading, Notice, StatusBadge, brl, errorText } from '../components/ui';
import { usePeopleBalances } from '../lib/queries';

/**
 * Tela Pessoas (ADR-0004, ADR-0009): por pessoa, o que ela te deve (entradas dela a receber) e o
 * que você deve a ela ("Pagar a"), separando o vencido até este mês do previsto. Abrir o card
 * mostra os lançamentos; cada um leva ao mês dele. O cadastro de pessoas fica em Categorias.
 */
export function PeoplePage({ walletId }: { walletId: string }) {
  const balances = usePeopleBalances(walletId);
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
            <PersonCard key={b.person.id} b={b} />
          ))}
        </div>
      )}
    </div>
  );
}

function PersonCard({ b }: { b: PersonBalance }) {
  const [open, setOpen] = useState(false);
  const owesMe = b.lines.filter((l) => l.type === 'income');
  const iOwe = b.lines.filter((l) => l.type === 'expense');
  const detailId = `pessoa-${b.person.id}`;
  return (
    <section className="ff-card app-person" aria-labelledby={`${detailId}-name`}>
      <header className="ff-card__header">
        <h2 className="ff-card__title" id={`${detailId}-name`}>
          {b.person.name}
          {b.person.archived && <span className="ff-caption app-person__archived"> (removida)</span>}
        </h2>
      </header>
      <div className="app-person__body">
        <dl className="app-person__totals">
          <Total label="Te deve" due={b.owesMe.dueCents} upcoming={b.owesMe.upcomingCents} monthly={b.recurring.owesMeCents} tone="in" />
          <Total label="Você deve" due={b.iOwe.dueCents} upcoming={b.iOwe.upcomingCents} monthly={b.recurring.iOweCents} tone="out" />
        </dl>
        {b.lines.length > 0 && (
          <button type="button" className="ff-link app-person__toggle" aria-expanded={open} aria-controls={detailId} onClick={() => setOpen(!open)}>
            {open ? 'Esconder os lançamentos' : `Ver os lançamentos (${b.lines.length})`}
            <Icon name={open ? 'up' : 'down'} />
          </button>
        )}
        {open && (
          <div id={detailId} className="app-person__detail">
            {owesMe.length > 0 && <Lines title="Te deve" lines={owesMe} />}
            {iOwe.length > 0 && <Lines title="Você deve" lines={iOwe} />}
          </div>
        )}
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

function Lines({ title, lines }: { title: string; lines: PersonBalanceLine[] }) {
  const navigate = useNavigate();
  return (
    <div className="app-person__group">
      <h3 className="app-person__grouptitle">{title}</h3>
      <ul className="app-person__lines">
        {lines.map((l) => (
          <li key={l.occurrenceId}>
            <button type="button" className="app-person__line" onClick={() => navigate(`/?mes=${l.month}&aba=${l.type === 'income' ? 'entradas' : 'despesas'}`)}>
              <span className="app-person__linemain">
                <strong>{l.description}</strong>
                <span className="ff-caption">
                  {[l.installmentLabel, formatMonthShort(l.month, true), l.type === 'income' ? (l.linkedExpense ? `Reembolso de ${l.linkedExpense.description}` : 'Sem despesa vinculada') : null]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className="app-person__lineend">
                <span className="ff-num">{brl(l.remainingCents)}</span>
                {l.late && <StatusBadge status="late" label="Atrasado" />}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
