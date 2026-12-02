import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { migrationsFolder, runMigrations } from '../src/db/migrate';
import { TEST_DB } from './helpers';

/**
 * Backfill do mês do gasto (ADR-0004, ADR-0005). A migração 0003 preencheu `charge_month`
 * pela data da compra, pelo número da parcela e, nas recorrentes no crédito, pelo
 * fechamento da fatura. A 0006 recalcula o crédito pela fatura: o mês em que cai a maior
 * parte do período de compras dela.
 */
describe('migrações 0003 e 0006: backfill do mês do gasto', () => {
  const { db, pool } = createDb(TEST_DB);
  const tmp = mkdtempSync(path.join(tmpdir(), 'ff-migrations-'));
  afterAll(async () => {
    rmSync(tmp, { recursive: true, force: true });
    await pool.end();
  });

  it('preenche o mês do gasto dos lançamentos existentes', async () => {
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    // Cópia das migrações com o journal cortado antes de `tag`.
    cpSync(migrationsFolder(), tmp, { recursive: true });
    const journalPath = path.join(tmp, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
    const migrateBefore = async (tag: string) => {
      const upTo = journal.entries.findIndex((e: { tag: string }) => e.tag === tag);
      expect(upTo).toBeGreaterThan(0);
      writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, upTo) }));
      await migrate(drizzle(pool), { migrationsFolder: tmp });
    };
    await migrateBefore('0003_mes_do_gasto');

    const one = async (q: string, params: unknown[] = []) => (await pool.query(q, params)).rows[0];
    const wallet = (await one(`insert into wallets (name, kind) values ('W', 'personal') returning id`)).id;
    // Cartão que fecha dia 25 e vence dia 1.
    const card = (await one(`insert into accounts (wallet_id, name, bank, kind, closing_day, due_day) values ($1, 'Nu', 'Nubank', 'credit_card', 25, 1) returning id`, [wallet])).id;
    const inv: Record<string, string> = {};
    for (const [month, closing, due] of [
      ['2026-11', '2026-10-25', '2026-11-01'],
      ['2026-12', '2026-11-25', '2026-12-01'],
      ['2027-01', '2026-12-25', '2027-01-01'],
      ['2027-02', '2027-01-25', '2027-02-01'],
    ]) {
      inv[month!] = (await one(`insert into invoices (wallet_id, account_id, reference_month, closing_date, due_date) values ($1, $2, $3, $4, $5) returning id`, [wallet, card, month, closing, due])).id;
    }
    const item = async (form: string, method: string, entry: string, extra = '', extraVals: unknown[] = []) =>
      (
        await one(
          `insert into items (wallet_id, type, form, description, method, account_id, entry_date, start_month${extra ? `, ${extra}` : ''})
           values ($1, 'expense', $2, $3, $4, $5, $6, $7${extraVals.map((_, i) => `, $${8 + i}`).join('')}) returning id`,
          [wallet, form, `${form}-${entry}`, method, method === 'credit' ? card : null, entry, entry.slice(0, 7), ...extraVals],
        )
      ).id as string;
    const occ = async (itemId: string, month: string, n: number | null, invoice: string | null) =>
      (
        await one(
          `insert into occurrences (wallet_id, item_id, competence_month, installment_number, expected_cents, invoice_id) values ($1, $2, $3, $4, 100, $5) returning id`,
          [wallet, itemId, month, n, invoice],
        )
      ).id as string;

    // Única no crédito de 28/10, na fatura de dez → out.
    const single = await occ(await item('single', 'credit', '2026-10-28'), '2026-12', null, inv['2026-12']!);
    // Parcelada de 10/11 → nov, dez, jan.
    const inst = await item('installment', 'credit', '2026-11-10', 'installments, total_cents', [3, 300]);
    const parcels = [await occ(inst, '2026-12', 1, inv['2026-12']!), await occ(inst, '2027-01', 2, inv['2027-01']!), await occ(inst, '2027-02', 3, inv['2027-02']!)];
    // Parcela antiga importada da fatura ("PARC 08/10" de março, na fatura de nov) → mês anterior ao da fatura.
    const imported = await occ(await item('installment', 'credit', '2026-03-21', 'installments, total_cents', [3, 300]), '2026-11', 1, inv['2026-11']!);
    // Última parcela antiga ("PARC 06/06" de maio) importada como única, na fatura de nov → mês anterior ao da fatura.
    const lastParcel = await occ(await item('single', 'credit', '2026-05-26'), '2026-11', null, inv['2026-11']!);
    // Recorrente no crédito dia 28: a fatura de jan (fecha 25/12) é a da cobrança de 28/11; dia 10: a de dez é a de 10/11.
    const rec28 = await occ(await item('recurring', 'credit', '2026-10-28'), '2027-01', null, inv['2027-01']!);
    const rec10 = await occ(await item('recurring', 'credit', '2026-11-10'), '2026-12', null, inv['2026-12']!);
    // Fora do crédito: o próprio mês. Ajuste da fatura: o mês da fatura.
    const boleto = await occ(await item('single', 'boleto', '2026-10-03'), '2026-10', null, null);
    const adjustment = await occ(await item('single', 'credit', '2026-11-25', 'system_kind', ['invoice_adjustment']), '2026-12', null, inv['2026-12']!);
    // Cartão que fecha dia 28 e vence dia 5, só com a fatura de dez gravada: compra de 30/10.
    const xp = (await one(`insert into accounts (wallet_id, name, bank, kind, closing_day, due_day) values ($1, 'XP', 'XP', 'credit_card', 28, 5) returning id`, [wallet])).id;
    const xpDec = (await one(`insert into invoices (wallet_id, account_id, reference_month, closing_date, due_date) values ($1, $2, '2026-12', '2026-11-28', '2026-12-05') returning id`, [wallet, xp])).id;
    const xpItem = (
      await one(`insert into items (wallet_id, type, form, description, method, account_id, entry_date, start_month) values ($1, 'expense', 'single', 'Uber', 'credit', $2, '2026-10-30', '2026-10') returning id`, [wallet, xp])
    ).id;
    const uber = await occ(xpItem, '2026-12', null, xpDec);

    const charge = async (id: string) => (await one('select charge_month from occurrences where id = $1', [id])).charge_month;

    // 0003: o mês da compra.
    await migrateBefore('0006_mes_do_gasto_pela_fatura');
    expect([await charge(single), await charge(uber)]).toEqual(['2026-10', '2026-10']);
    expect(await Promise.all(parcels.map(charge))).toEqual(['2026-11', '2026-12', '2027-01']);
    expect([await charge(imported), await charge(lastParcel)]).toEqual(['2026-10', '2026-10']);
    expect([await charge(rec28), await charge(rec10)]).toEqual(['2026-11', '2026-11']);
    expect([await charge(boleto), await charge(adjustment)]).toEqual(['2026-10', '2026-12']);
    const nulls = await one('select count(*)::int as n from occurrences where charge_month is null');
    expect(nulls.n).toBe(0);

    // 0006: o mês do período de compras da fatura. 0009: o ajuste vai para o mês do gasto da fatura.
    await runMigrations(db);
    // Fatura de dez da Nu (compras de 25/10 a 24/11) → nov; da XP (28/10 a 27/11, fatura de nov padrão) → nov.
    expect([await charge(single), await charge(uber)]).toEqual(['2026-11', '2026-11']);
    expect(await Promise.all(parcels.map(charge))).toEqual(['2026-11', '2026-12', '2027-01']);
    // Fatura de nov sem a de out gravada: compras de 25/09 a 24/10 → out.
    expect([await charge(imported), await charge(lastParcel)]).toEqual(['2026-10', '2026-10']);
    // A cobrança de 28/11 está na fatura de jan (compras de 25/11 a 24/12) → dez.
    expect([await charge(rec28), await charge(rec10)]).toEqual(['2026-12', '2026-11']);
    // O ajuste da fatura de dez da Nu (compras de 25/10 a 24/11) conta em nov, junto com as compras.
    expect([await charge(boleto), await charge(adjustment)]).toEqual(['2026-10', '2026-11']);
    const invs = (await pool.query('select reference_month, charge_month from invoices')).rows as Array<{ reference_month: string; charge_month: string }>;
    expect(invs.length).toBeGreaterThan(0);
    expect(invs.every((r) => r.charge_month < r.reference_month)).toBe(true);
  });
});
