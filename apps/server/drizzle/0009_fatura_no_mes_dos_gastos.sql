-- Fatura no mês dos gastos (ADR-0005): cada fatura guarda o seu mês do gasto, o mês em que cai a
-- maior parte do período de compras (do fechamento da anterior até a véspera do seu), o mesmo
-- cálculo de `invoiceChargeMonth` e da migração 0006. A fatura aparece e conta nesse mês.
ALTER TABLE "invoices" ADD COLUMN "charge_month" char(7);--> statement-breakpoint
WITH f AS (
  SELECT inv."id",
    inv."closing_date" AS closing,
    prev."closing_date" AS prev_closing,
    a."closing_day" AS cd,
    a."due_day" AS dd,
    (to_date(inv."reference_month" || '-01', 'YYYY-MM-DD') - interval '1 month')::date AS pm
  FROM "invoices" inv
  JOIN "accounts" a ON a."id" = inv."account_id"
  LEFT JOIN "invoices" prev ON prev."account_id" = inv."account_id"
    AND prev."reference_month" = to_char(to_date(inv."reference_month" || '-01', 'YYYY-MM-DD') - interval '1 month', 'YYYY-MM')
),
d AS (
  SELECT f.*,
    f.pm + (least(f.cd, extract(day from (f.pm + interval '1 month' - interval '1 day'))::int) - 1) AS def_closing,
    f.pm + (least(f.dd, extract(day from (f.pm + interval '1 month' - interval '1 day'))::int) - 1) AS def_due,
    (f.pm - interval '1 month')::date AS ppm
  FROM f
),
c AS (
  SELECT d."id", d.closing,
    coalesce(
      d.prev_closing,
      CASE WHEN d.def_closing < d.def_due THEN d.def_closing
        ELSE d.ppm + (least(d.cd, extract(day from (d.ppm + interval '1 month' - interval '1 day'))::int) - 1)
      END
    ) AS from_date
  FROM d
)
UPDATE "invoices" inv
SET "charge_month" = to_char(c.from_date + greatest(0, (c.closing - c.from_date - 1) / 2), 'YYYY-MM')
FROM c
WHERE c."id" = inv."id";--> statement-breakpoint
-- Cartão sem dias de fechamento/vencimento (não deveria existir): o mês anterior ao da fatura.
UPDATE "invoices" SET "charge_month" = to_char(to_date("reference_month" || '-01', 'YYYY-MM-DD') - interval '1 month', 'YYYY-MM') WHERE "charge_month" IS NULL;--> statement-breakpoint
-- "Ajuste da fatura" e "Saldo restante da fatura" passam a contar no mês do gasto da fatura em que estão.
UPDATE "occurrences" o
SET "charge_month" = inv."charge_month"
FROM "items" i, "invoices" inv
WHERE i."id" = o."item_id" AND i."system_kind" IS NOT NULL AND inv."id" = o."invoice_id" AND o."charge_month" IS DISTINCT FROM inv."charge_month";--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "charge_month" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "invoices_wallet_charge_idx" ON "invoices" USING btree ("wallet_id","charge_month");
