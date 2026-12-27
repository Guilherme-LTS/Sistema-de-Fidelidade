import { sql } from "drizzle-orm";
import { db } from "../../../infra/database/db.js";
import { AppError } from "../../../shared/errors/app-error.js";

export interface ReportDateRange {
  fromIso: string;
  toIso: string;
}

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function parseReportDateRange(from?: string, to?: string): ReportDateRange {
  const now = new Date();
  const defaultFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  let fromDate: Date;
  if (!from) {
    fromDate = defaultFrom;
  } else if (DATE_ONLY_REGEX.test(from.trim())) {
    fromDate = new Date(`${from.trim()}T00:00:00.000-03:00`);
  } else {
    fromDate = new Date(from.trim());
  }

  let toDate: Date;
  if (!to) {
    toDate = now;
  } else if (DATE_ONLY_REGEX.test(to.trim())) {
    toDate = new Date(`${to.trim()}T23:59:59.999-03:00`);
  } else {
    toDate = new Date(to.trim());
  }

  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
    throw new AppError("Parâmetros de período inválidos. Use datas ISO ou YYYY-MM-DD.", 400);
  }

  if (fromDate.getTime() > toDate.getTime()) {
    throw new AppError("A data inicial ('from') não pode ser posterior à data final ('to').", 400);
  }

  return {
    fromIso: fromDate.toISOString(),
    toIso: toDate.toISOString(),
  };
}

export class PdvReportsService {
  async getSummary(tenantId: string, range: ReportDateRange) {
    const [totalsRes, channelRes, methodRes, canceledRes] = await Promise.all([
      db.execute<{
        order_count: number;
        subtotal_cents: number;
        discount_cents: number;
        service_fee_cents: number;
        delivery_fee_cents: number;
        net_revenue_cents: number;
        change_cents: number;
      }>(sql`
        SELECT
          COUNT(*)::int AS order_count,
          COALESCE(SUM(subtotal_cents), 0)::bigint AS subtotal_cents,
          COALESCE(SUM(discount_cents), 0)::bigint AS discount_cents,
          COALESCE(SUM(service_fee_cents), 0)::bigint AS service_fee_cents,
          COALESCE(SUM(delivery_fee_cents), 0)::bigint AS delivery_fee_cents,
          COALESCE(SUM(total_cents), 0)::bigint AS net_revenue_cents,
          COALESCE(SUM(change_cents), 0)::bigint AS change_cents
        FROM orders
        WHERE tenant_id = ${tenantId}
          AND status = 'paid'
          AND COALESCE(closed_at, opened_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(closed_at, opened_at) <= ${range.toIso}::timestamptz
      `),
      db.execute<{
        channel: string;
        order_count: number;
        revenue_cents: number;
        discount_cents: number;
      }>(sql`
        SELECT
          channel,
          COUNT(*)::int AS order_count,
          COALESCE(SUM(total_cents), 0)::bigint AS revenue_cents,
          COALESCE(SUM(discount_cents), 0)::bigint AS discount_cents
        FROM orders
        WHERE tenant_id = ${tenantId}
          AND status = 'paid'
          AND COALESCE(closed_at, opened_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(closed_at, opened_at) <= ${range.toIso}::timestamptz
        GROUP BY channel
        ORDER BY revenue_cents DESC
      `),
      db.execute<{
        method: string;
        fiscal_treatment: string;
        payment_count: number;
        amount_cents: number;
      }>(sql`
        SELECT
          sp.method,
          sp.fiscal_treatment,
          COUNT(*)::int AS payment_count,
          COALESCE(SUM(sp.amount_cents), 0)::bigint AS amount_cents
        FROM sale_payments sp
        INNER JOIN orders o ON o.id = sp.order_id AND o.tenant_id = sp.tenant_id
        WHERE sp.tenant_id = ${tenantId}
          AND o.status = 'paid'
          AND sp.status = 'captured'
          AND COALESCE(o.closed_at, o.opened_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(o.closed_at, o.opened_at) <= ${range.toIso}::timestamptz
        GROUP BY sp.method, sp.fiscal_treatment
        ORDER BY amount_cents DESC
      `),
      db.execute<{
        canceled_count: number;
        canceled_cents: number;
      }>(sql`
        SELECT
          COUNT(*)::int AS canceled_count,
          COALESCE(SUM(total_cents), 0)::bigint AS canceled_cents
        FROM orders
        WHERE tenant_id = ${tenantId}
          AND status = 'canceled'
          AND (cancel_reason IS NULL OR cancel_reason NOT LIKE 'Mesa mesclada%')
          AND COALESCE(canceled_at, opened_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(canceled_at, opened_at) <= ${range.toIso}::timestamptz
      `),
    ]);

    const t = totalsRes.rows[0];
    const orderCount = Number(t?.order_count || 0);
    const subtotalCents = Number(t?.subtotal_cents || 0);
    const discountCents = Number(t?.discount_cents || 0);
    const serviceFeeCents = Number(t?.service_fee_cents || 0);
    const deliveryFeeCents = Number(t?.delivery_fee_cents || 0);
    const netRevenueCents = Number(t?.net_revenue_cents || 0);
    const grossRevenueCents = netRevenueCents + discountCents;
    const avgTicketCents = orderCount > 0 ? Math.round(netRevenueCents / orderCount) : 0;

    let totalMonetaryPaymentsCents = 0;
    let totalCashbackRedeemedCents = 0;

    const byPaymentMethod = methodRes.rows.map((row) => {
      const amountCents = Number(row.amount_cents || 0);
      const isCashback = row.method === "cashback" || row.fiscal_treatment === "discount";
      if (isCashback) {
        totalCashbackRedeemedCents += amountCents;
      } else {
        totalMonetaryPaymentsCents += amountCents;
      }
      return {
        method: row.method,
        fiscalTreatment: row.fiscal_treatment,
        paymentCount: Number(row.payment_count || 0),
        amountCents,
      };
    });

    const byChannel = channelRes.rows.map((row) => {
      const count = Number(row.order_count || 0);
      const revenueCents = Number(row.revenue_cents || 0);
      return {
        channel: row.channel,
        orderCount: count,
        revenueCents,
        discountCents: Number(row.discount_cents || 0),
        avgTicketCents: count > 0 ? Math.round(revenueCents / count) : 0,
      };
    });

    return {
      period: range,
      orderCount,
      grossRevenueCents,
      netRevenueCents,
      subtotalCents,
      discountCents,
      serviceFeeCents,
      deliveryFeeCents,
      avgTicketCents,
      totalMonetaryPaymentsCents,
      totalCashbackRedeemedCents,
      canceledOrderCount: Number(canceledRes.rows[0]?.canceled_count || 0),
      canceledRevenueCents: Number(canceledRes.rows[0]?.canceled_cents || 0),
      byChannel,
      byPaymentMethod,
      cashbackDiscountSeparated: {
        cashbackCents: totalCashbackRedeemedCents,
        monetaryCents: totalMonetaryPaymentsCents,
      },
    };
  }

  async getSalesByHour(tenantId: string, range: ReportDateRange) {
    const res = await db.execute<{
      hour: number;
      order_count: number;
      revenue_cents: number;
    }>(sql`
      SELECT
        EXTRACT(HOUR FROM (COALESCE(closed_at, opened_at) AT TIME ZONE 'America/Sao_Paulo'))::int AS hour,
        COUNT(*)::int AS order_count,
        COALESCE(SUM(total_cents), 0)::bigint AS revenue_cents
      FROM orders
      WHERE tenant_id = ${tenantId}
        AND status = 'paid'
        AND COALESCE(closed_at, opened_at) >= ${range.fromIso}::timestamptz
        AND COALESCE(closed_at, opened_at) <= ${range.toIso}::timestamptz
      GROUP BY 1
      ORDER BY 1 ASC
    `);

    const byHourMap = new Map<number, { orderCount: number; revenueCents: number }>();
    for (const row of res.rows) {
      byHourMap.set(Number(row.hour), {
        orderCount: Number(row.order_count || 0),
        revenueCents: Number(row.revenue_cents || 0),
      });
    }

    const buckets = Array.from({ length: 24 }, (_, hour) => {
      const data = byHourMap.get(hour) || { orderCount: 0, revenueCents: 0 };
      return {
        hour,
        label: `${String(hour).padStart(2, "0")}:00`,
        orderCount: data.orderCount,
        revenueCents: data.revenueCents,
        avgTicketCents:
          data.orderCount > 0 ? Math.round(data.revenueCents / data.orderCount) : 0,
      };
    });

    return {
      period: range,
      timezone: "America/Sao_Paulo",
      buckets,
    };
  }

  async getLoyaltyComparison(tenantId: string, range: ReportDateRange) {
    const [segRes, cashbackRes] = await Promise.all([
      db.execute<{
        is_identified: boolean;
        order_count: number;
        revenue_cents: number;
        points_tx_count: number;
        cashback_lot_count: number;
      }>(sql`
        SELECT
          (customer_id IS NOT NULL) AS is_identified,
          COUNT(*)::int AS order_count,
          COALESCE(SUM(total_cents), 0)::bigint AS revenue_cents,
          COUNT(loyalty_points_tx_id)::int AS points_tx_count,
          COUNT(cashback_lot_id)::int AS cashback_lot_count
        FROM orders
        WHERE tenant_id = ${tenantId}
          AND status = 'paid'
          AND COALESCE(closed_at, opened_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(closed_at, opened_at) <= ${range.toIso}::timestamptz
        GROUP BY 1
      `),
      db.execute<{
        redeemed_cents: number;
        redemption_count: number;
      }>(sql`
        SELECT
          COALESCE(SUM(sp.amount_cents), 0)::bigint AS redeemed_cents,
          COUNT(*)::int AS redemption_count
        FROM sale_payments sp
        INNER JOIN orders o ON o.id = sp.order_id AND o.tenant_id = sp.tenant_id
        WHERE sp.tenant_id = ${tenantId}
          AND o.status = 'paid'
          AND sp.status = 'captured'
          AND sp.method = 'cashback'
          AND COALESCE(o.closed_at, o.opened_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(o.closed_at, o.opened_at) <= ${range.toIso}::timestamptz
      `),
    ]);

    const identifiedRow = segRes.rows.find((r) => r.is_identified === true);
    const anonymousRow = segRes.rows.find((r) => r.is_identified === false);

    const idOrders = Number(identifiedRow?.order_count || 0);
    const idRevenue = Number(identifiedRow?.revenue_cents || 0);
    const idAvgTicket = idOrders > 0 ? Math.round(idRevenue / idOrders) : 0;

    const anonOrders = Number(anonymousRow?.order_count || 0);
    const anonRevenue = Number(anonymousRow?.revenue_cents || 0);
    const anonAvgTicket = anonOrders > 0 ? Math.round(anonRevenue / anonOrders) : 0;

    const totalOrders = idOrders + anonOrders;
    const totalRevenue = idRevenue + anonRevenue;

    const liftCents = idAvgTicket - anonAvgTicket;
    const liftPercent =
      anonOrders > 0 && anonAvgTicket > 0
        ? Number(((liftCents / anonAvgTicket) * 100).toFixed(2))
        : 0;

    return {
      period: range,
      identified: {
        orderCount: idOrders,
        revenueCents: idRevenue,
        avgTicketCents: idAvgTicket,
        orderSharePercent: totalOrders > 0 ? Number(((idOrders / totalOrders) * 100).toFixed(2)) : 0,
        revenueSharePercent:
          totalRevenue > 0 ? Number(((idRevenue / totalRevenue) * 100).toFixed(2)) : 0,
        pointsTxCount: Number(identifiedRow?.points_tx_count || 0),
        cashbackLotCount: Number(identifiedRow?.cashback_lot_count || 0),
      },
      anonymous: {
        orderCount: anonOrders,
        revenueCents: anonRevenue,
        avgTicketCents: anonAvgTicket,
        orderSharePercent:
          totalOrders > 0 ? Number(((anonOrders / totalOrders) * 100).toFixed(2)) : 0,
        revenueSharePercent:
          totalRevenue > 0 ? Number(((anonRevenue / totalRevenue) * 100).toFixed(2)) : 0,
      },
      avgTicketLiftCents: liftCents,
      avgTicketLiftPercent: liftPercent,
      cashbackRedeemedCents: Number(cashbackRes.rows[0]?.redeemed_cents || 0),
      cashbackRedemptionCount: Number(cashbackRes.rows[0]?.redemption_count || 0),
    };
  }

  async getAbcProducts(tenantId: string, range: ReportDateRange) {
    const res = await db.execute<{
      product_id: string | null;
      product_name: string;
      sku: string | null;
      quantity_millis: number;
      order_count: number;
      revenue_cents: number;
    }>(sql`
      SELECT
        oi.product_id,
        MAX(oi.product_name_snapshot) AS product_name,
        MAX(oi.sku_snapshot) AS sku,
        COALESCE(SUM(oi.quantity_millis), 0)::bigint AS quantity_millis,
        COUNT(DISTINCT oi.order_id)::int AS order_count,
        COALESCE(SUM(oi.line_total_cents), 0)::bigint AS revenue_cents
      FROM order_items oi
      INNER JOIN orders o ON o.id = oi.order_id AND o.tenant_id = oi.tenant_id
      WHERE oi.tenant_id = ${tenantId}
        AND o.status = 'paid'
        AND oi.kds_status <> 'canceled'
        AND COALESCE(o.closed_at, o.opened_at) >= ${range.fromIso}::timestamptz
        AND COALESCE(o.closed_at, o.opened_at) <= ${range.toIso}::timestamptz
      GROUP BY COALESCE(oi.product_id::text, oi.product_name_snapshot), oi.product_id
      ORDER BY revenue_cents DESC, quantity_millis DESC
    `);

    const totalRevenueCents = res.rows.reduce(
      (sum, row) => sum + Number(row.revenue_cents || 0),
      0
    );

    let cumulativeRevenueCents = 0;
    const products = res.rows.map((row) => {
      const revenueCents = Number(row.revenue_cents || 0);
      const prevSharePercent =
        totalRevenueCents > 0 ? (cumulativeRevenueCents / totalRevenueCents) * 100 : 0;
      cumulativeRevenueCents += revenueCents;

      const sharePercent =
        totalRevenueCents > 0 ? Number(((revenueCents / totalRevenueCents) * 100).toFixed(2)) : 0;
      const cumulativeSharePercent =
        totalRevenueCents > 0
          ? Number(((cumulativeRevenueCents / totalRevenueCents) * 100).toFixed(2))
          : 0;

      let abcClass: "A" | "B" | "C" = "C";
      if (totalRevenueCents > 0 && revenueCents > 0) {
        if (prevSharePercent < 80) {
          abcClass = "A";
        } else if (prevSharePercent < 95) {
          abcClass = "B";
        }
      }

      return {
        productId: row.product_id,
        productName: row.product_name,
        sku: row.sku,
        quantityMillis: Number(row.quantity_millis || 0),
        quantityFormatted: Number(row.quantity_millis || 0) / 1000,
        orderCount: Number(row.order_count || 0),
        revenueCents,
        sharePercent,
        cumulativeSharePercent,
        abcClass,
      };
    });

    return {
      period: range,
      totalRevenueCents,
      totalProducts: products.length,
      summary: {
        A: products.filter((p) => p.abcClass === "A").length,
        B: products.filter((p) => p.abcClass === "B").length,
        C: products.filter((p) => p.abcClass === "C").length,
      },
      products,
    };
  }

  async getExceptions(tenantId: string, range: ReportDateRange) {
    const [
      grossRes,
      cancellationsRes,
      itemVoidsRes,
      discountsRes,
      refundsRes,
      byOperatorRes,
      byOperatorDiscountsRes,
      cashVariancesRes,
      cashOutflowsRes,
    ] = await Promise.all([
      db.execute<{ gross_revenue_cents: number }>(sql`
        SELECT COALESCE(SUM(total_cents + discount_cents), 0)::bigint AS gross_revenue_cents
        FROM orders
        WHERE tenant_id = ${tenantId}
          AND status = 'paid'
          AND COALESCE(closed_at, opened_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(closed_at, opened_at) <= ${range.toIso}::timestamptz
      `),
      db.execute<{ count: number; total_cents: number }>(sql`
        SELECT
          COUNT(*)::int AS count,
          COALESCE(SUM(total_cents), 0)::bigint AS total_cents
        FROM orders
        WHERE tenant_id = ${tenantId}
          AND status = 'canceled'
          AND (cancel_reason IS NULL OR cancel_reason NOT LIKE 'Mesa mesclada%')
          AND COALESCE(canceled_at, opened_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(canceled_at, opened_at) <= ${range.toIso}::timestamptz
      `),
      db.execute<{
        total_void_count: number;
        total_void_cents: number;
        post_kitchen_count: number;
        post_kitchen_cents: number;
        was_produced_count: number;
        was_produced_cents: number;
      }>(sql`
        SELECT
          COUNT(*)::int AS total_void_count,
          COALESCE(SUM(line_total_cents), 0)::bigint AS total_void_cents,
          COUNT(*) FILTER (WHERE sent_to_kds_at IS NOT NULL)::int AS post_kitchen_count,
          COALESCE(SUM(line_total_cents) FILTER (WHERE sent_to_kds_at IS NOT NULL), 0)::bigint AS post_kitchen_cents,
          COUNT(*) FILTER (WHERE was_produced = true)::int AS was_produced_count,
          COALESCE(SUM(line_total_cents) FILTER (WHERE was_produced = true), 0)::bigint AS was_produced_cents
        FROM order_items
        WHERE tenant_id = ${tenantId}
          AND kds_status = 'canceled'
          AND COALESCE(canceled_at, created_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(canceled_at, created_at) <= ${range.toIso}::timestamptz
      `),
      db.execute<{ count: number; total_cents: number }>(sql`
        SELECT
          COUNT(*)::int AS count,
          COALESCE(SUM(discount_cents), 0)::bigint AS total_cents
        FROM orders
        WHERE tenant_id = ${tenantId}
          AND status = 'paid'
          AND discount_cents > 0
          AND COALESCE(closed_at, opened_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(closed_at, opened_at) <= ${range.toIso}::timestamptz
      `),
      db.execute<{ status: string; count: number; total_cents: number }>(sql`
        SELECT
          status,
          COUNT(*)::int AS count,
          COALESCE(SUM(amount_cents), 0)::bigint AS total_cents
        FROM sale_refunds
        WHERE tenant_id = ${tenantId}
          AND created_at >= ${range.fromIso}::timestamptz
          AND created_at <= ${range.toIso}::timestamptz
        GROUP BY status
      `),
      db.execute<{
        actor_id: string;
        actor_name: string | null;
        event_type: string;
        event_count: number;
        total_cents: number;
      }>(sql`
        SELECT
          oe.actor_id,
          tu.name AS actor_name,
          oe.event_type,
          COUNT(*)::int AS event_count,
          COALESCE(SUM(
            CASE
              WHEN jsonb_typeof(oe.payload->'amountCents') = 'number' THEN (oe.payload->>'amountCents')::bigint
              WHEN jsonb_typeof(oe.payload->'totalCents') = 'number' THEN (oe.payload->>'totalCents')::bigint
              WHEN jsonb_typeof(oe.payload->'lineTotalCents') = 'number' THEN (oe.payload->>'lineTotalCents')::bigint
              ELSE 0
            END
          ), 0)::bigint AS total_cents
        FROM order_events oe
        LEFT JOIN tenant_users tu ON tu.id = oe.actor_id AND tu.tenant_id = oe.tenant_id
        WHERE oe.tenant_id = ${tenantId}
          AND (
            oe.event_type = 'ORDER_CANCELED'
            OR (
              oe.event_type = 'ITEM_CANCELED'
              AND COALESCE((oe.payload->>'isPostKitchen')::boolean, false) = true
            )
          )
          AND oe.created_at >= ${range.fromIso}::timestamptz
          AND oe.created_at <= ${range.toIso}::timestamptz
        GROUP BY oe.actor_id, tu.name, oe.event_type
        ORDER BY event_count DESC
      `),
      db.execute<{
        actor_id: string;
        actor_name: string | null;
        discount_count: number;
        discount_cents: number;
      }>(sql`
        SELECT
          COALESCE(o.discount_approved_by, last_disc.actor_id, o.closed_by, o.opened_by) AS actor_id,
          tu.name AS actor_name,
          COUNT(*)::int AS discount_count,
          COALESCE(SUM(o.discount_cents), 0)::bigint AS discount_cents
        FROM orders o
        LEFT JOIN LATERAL (
          SELECT oe.actor_id
          FROM order_events oe
          WHERE oe.tenant_id = o.tenant_id
            AND oe.order_id = o.id
            AND oe.event_type = 'DISCOUNT_APPLIED'
          ORDER BY oe.created_at DESC
          LIMIT 1
        ) last_disc ON o.discount_approved_by IS NULL
        LEFT JOIN tenant_users tu
          ON tu.id = COALESCE(o.discount_approved_by, last_disc.actor_id, o.closed_by, o.opened_by)
          AND tu.tenant_id = o.tenant_id
        WHERE o.tenant_id = ${tenantId}
          AND o.status = 'paid'
          AND o.discount_cents > 0
          AND COALESCE(o.closed_at, o.opened_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(o.closed_at, o.opened_at) <= ${range.toIso}::timestamptz
        GROUP BY 1, tu.name
        ORDER BY discount_cents DESC
      `),
      db.execute<{
        count: number;
        shortage_count: number;
        shortage_cents: number;
        overage_count: number;
        overage_cents: number;
        net_variance_cents: number;
      }>(sql`
        SELECT
          COUNT(*)::int AS count,
          COUNT(*) FILTER (WHERE variance_cents < 0)::int AS shortage_count,
          COALESCE(SUM(ABS(variance_cents)) FILTER (WHERE variance_cents < 0), 0)::bigint AS shortage_cents,
          COUNT(*) FILTER (WHERE variance_cents > 0)::int AS overage_count,
          COALESCE(SUM(variance_cents) FILTER (WHERE variance_cents > 0), 0)::bigint AS overage_cents,
          COALESCE(SUM(variance_cents), 0)::bigint AS net_variance_cents
        FROM cash_shifts
        WHERE tenant_id = ${tenantId}
          AND status = 'closed'
          AND variance_cents <> 0
          AND COALESCE(closed_at, opened_at) >= ${range.fromIso}::timestamptz
          AND COALESCE(closed_at, opened_at) <= ${range.toIso}::timestamptz
      `),
      db.execute<{
        bleed_count: number;
        bleed_cents: number;
        expense_count: number;
        expense_cents: number;
        total_outflow_cents: number;
      }>(sql`
        SELECT
          COUNT(*) FILTER (WHERE type = 'bleed_out')::int AS bleed_count,
          COALESCE(SUM(ABS(amount_cents)) FILTER (WHERE type = 'bleed_out'), 0)::bigint AS bleed_cents,
          COUNT(*) FILTER (WHERE type = 'expense_out')::int AS expense_count,
          COALESCE(SUM(ABS(amount_cents)) FILTER (WHERE type = 'expense_out'), 0)::bigint AS expense_cents,
          COALESCE(SUM(ABS(amount_cents)), 0)::bigint AS total_outflow_cents
        FROM cash_movements
        WHERE tenant_id = ${tenantId}
          AND type IN ('bleed_out', 'expense_out')
          AND created_at >= ${range.fromIso}::timestamptz
          AND created_at <= ${range.toIso}::timestamptz
      `),
    ]);

    const grossRevenueCents = Number(grossRes.rows[0]?.gross_revenue_cents || 0);
    const pctOfGross = (amountCents: number) =>
      grossRevenueCents > 0
        ? Number(((amountCents / grossRevenueCents) * 100).toFixed(2))
        : 0;

    const canceledCount = Number(cancellationsRes.rows[0]?.count || 0);
    const canceledCents = Number(cancellationsRes.rows[0]?.total_cents || 0);

    const voids = itemVoidsRes.rows[0];
    const totalVoidCount = Number(voids?.total_void_count || 0);
    const totalVoidCents = Number(voids?.total_void_cents || 0);
    const postKitchenCount = Number(voids?.post_kitchen_count || 0);
    const postKitchenCents = Number(voids?.post_kitchen_cents || 0);
    const wasProducedCount = Number(voids?.was_produced_count || 0);
    const wasProducedCents = Number(voids?.was_produced_cents || 0);

    const discountCount = Number(discountsRes.rows[0]?.count || 0);
    const discountCents = Number(discountsRes.rows[0]?.total_cents || 0);

    const refundsByStatus = refundsRes.rows.map((r) => ({
      status: r.status,
      count: Number(r.count || 0),
      totalCents: Number(r.total_cents || 0),
    }));
    const effectiveRefunds = refundsByStatus.filter((r) => r.status !== "failed");
    const totalRefundCount = effectiveRefunds.reduce((sum, r) => sum + r.count, 0);
    const totalRefundCents = effectiveRefunds.reduce((sum, r) => sum + r.totalCents, 0);

    const cv = cashVariancesRes.rows[0];
    const cashVariances = {
      count: Number(cv?.count || 0),
      shortageCount: Number(cv?.shortage_count || 0),
      shortageCents: Number(cv?.shortage_cents || 0),
      overageCount: Number(cv?.overage_count || 0),
      overageCents: Number(cv?.overage_cents || 0),
      netVarianceCents: Number(cv?.net_variance_cents || 0),
    };

    const co = cashOutflowsRes.rows[0];
    const cashOutflows = {
      bleedCount: Number(co?.bleed_count || 0),
      bleedCents: Number(co?.bleed_cents || 0),
      expenseCount: Number(co?.expense_count || 0),
      expenseCents: Number(co?.expense_cents || 0),
      totalOutflowCents: Number(co?.total_outflow_cents || 0),
    };

    // Agrupa eventos por operador/supervisor
    const operatorMap = new Map<
      string,
      {
        actorId: string;
        actorName: string;
        ordersCanceledCount: number;
        ordersCanceledCents: number;
        itemsCanceledCount: number;
        itemsCanceledCents: number;
        discountsAppliedCount: number;
        discountsAppliedCents: number;
      }
    >();

    for (const row of byOperatorRes.rows) {
      const existing = operatorMap.get(row.actor_id) || {
        actorId: row.actor_id,
        actorName: row.actor_name || "Operador",
        ordersCanceledCount: 0,
        ordersCanceledCents: 0,
        itemsCanceledCount: 0,
        itemsCanceledCents: 0,
        discountsAppliedCount: 0,
        discountsAppliedCents: 0,
      };
      const count = Number(row.event_count || 0);
      const cents = Number(row.total_cents || 0);

      if (row.event_type === "ORDER_CANCELED") {
        existing.ordersCanceledCount += count;
        existing.ordersCanceledCents += cents;
      } else if (row.event_type === "ITEM_CANCELED") {
        existing.itemsCanceledCount += count;
        existing.itemsCanceledCents += cents;
      }
      operatorMap.set(row.actor_id, existing);
    }

    for (const row of byOperatorDiscountsRes.rows) {
      const existing = operatorMap.get(row.actor_id) || {
        actorId: row.actor_id,
        actorName: row.actor_name || "Operador",
        ordersCanceledCount: 0,
        ordersCanceledCents: 0,
        itemsCanceledCount: 0,
        itemsCanceledCents: 0,
        discountsAppliedCount: 0,
        discountsAppliedCents: 0,
      };
      existing.discountsAppliedCount += Number(row.discount_count || 0);
      existing.discountsAppliedCents += Number(row.discount_cents || 0);
      operatorMap.set(row.actor_id, existing);
    }

    return {
      period: range,
      grossRevenueCents,
      orderCancellations: {
        count: canceledCount,
        totalCents: canceledCents,
        percentOfGrossRevenue: pctOfGross(canceledCents),
      },
      itemVoids: {
        totalCount: totalVoidCount,
        totalCents: totalVoidCents,
        percentOfGrossRevenue: pctOfGross(totalVoidCents),
        postKitchenCount,
        postKitchenCents,
        postKitchenPercentOfGrossRevenue: pctOfGross(postKitchenCents),
        wasProducedCount,
        wasProducedCents,
        wasProducedPercentOfGrossRevenue: pctOfGross(wasProducedCents),
      },
      discounts: {
        count: discountCount,
        totalCents: discountCents,
        percentOfGrossRevenue: pctOfGross(discountCents),
      },
      refunds: {
        count: totalRefundCount,
        totalCents: totalRefundCents,
        percentOfGrossRevenue: pctOfGross(totalRefundCents),
        byStatus: refundsByStatus,
      },
      cashVariances,
      cashOutflows,
      byOperator: Array.from(operatorMap.values()),
    };
  }
}

export const pdvReportsService = new PdvReportsService();
