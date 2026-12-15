import { sql } from 'drizzle-orm';
import { getMythoriaDb } from '@/db';
import { marketingCashCtes, marketingRefundCtes } from './marketing';
import type {
  AnalyticsAggregationRange,
  WalletGrantsAggregation,
} from '@/lib/analytics/registrations';
import type { RevenueAggregation } from '@/lib/analytics/revenue';
import {
  LEGACY_SERVICE_USAGE_EVENT_TYPES,
  type ServiceUsageAggregation,
  type ServiceUsageEventType,
} from '@/lib/analytics/service-usage';
import type { ResolvedStatisticsWindow } from '@/lib/analytics/statisticsWindow';

function reportingBounds(window: ResolvedStatisticsWindow, rows: { bucketStart: string }[]) {
  if (window.kind === 'bounded') {
    return { startDate: window.start.toISOString(), endDate: window.end.toISOString() };
  }
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  return {
    startDate: rows[0]?.bucketStart ?? monthStart.toISOString(),
    endDate: rows[rows.length - 1]?.bucketStart ?? monthStart.toISOString(),
  };
}

function reportingTime(window: ResolvedStatisticsWindow, column: ReturnType<typeof sql>) {
  const bucket = sql`date_trunc(${window.granularity}, ${column}, 'UTC')`;
  if (window.kind === 'forever') {
    return { bucket, filter: sql`true`, end: sql`now()` };
  }
  const start = sql`${window.start.toISOString()}::timestamptz`;
  const nextDay = new Date(window.end);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const end = sql`${nextDay.toISOString()}::timestamptz`;
  return { bucket, filter: sql`${column} >= ${start} AND ${column} < ${end}`, end };
}

async function directTableExists(
  table: 'direct_orders' | 'direct_wallet_ledger' | 'direct_entitlement_ledger',
) {
  const { rows } = await getMythoriaDb().execute<{ present: boolean }>(
    sql`SELECT to_regclass(${table}) IS NOT NULL AS present`,
  );
  return rows[0]?.present === true;
}

export async function queryRevenueSnapshot(
  window: ResolvedStatisticsWindow,
  range: AnalyticsAggregationRange,
): Promise<RevenueAggregation> {
  const { bucket, filter, end } = reportingTime(window, sql`at`);
  const cutoff = sql`least(${end}, now())`;
  const { rows } = await getMythoriaDb().execute<{
    bucket_start: string | Date;
    revenue_cents: string;
    transactions: string;
    refunded_cents: string;
  }>(sql`
    WITH ${marketingCashCtes(cutoff)}, ${marketingRefundCtes(cutoff)}, movements AS (
      SELECT paid_at AS at, gross AS cents, false AS refund FROM paid WHERE iso_currency = 'EUR'
      UNION ALL
      SELECT r.occurred_at, r.amount, true FROM refunds r JOIN paid p USING (order_id)
      WHERE r.currency = 'EUR' AND p.iso_currency = 'EUR'
    )
    SELECT ${bucket} AS bucket_start, coalesce(sum(cents) FILTER (WHERE NOT refund), 0) AS revenue_cents,
      count(*) FILTER (WHERE NOT refund) AS transactions,
      coalesce(sum(cents) FILTER (WHERE refund), 0) AS refunded_cents
    FROM movements WHERE ${filter}
    GROUP BY 1
    ORDER BY 1
  `);
  const buckets = rows.map((row) => ({
    bucketStart: new Date(row.bucket_start).toISOString(),
    revenueCents: Number(row.revenue_cents),
    transactions: Number(row.transactions),
    refundedCents: Number(row.refunded_cents),
  }));
  return { range, granularity: window.granularity, ...reportingBounds(window, buckets), buckets };
}

export async function queryServiceUsage(
  window: ResolvedStatisticsWindow,
  range: AnalyticsAggregationRange,
): Promise<ServiceUsageAggregation> {
  const legacy = reportingTime(window, sql`created_at`);
  const direct = reportingTime(window, sql`ordered.at`);
  const edit = reportingTime(window, sql`e.created_at`);
  const [hasOrders, hasEntitlements] = await Promise.all([
    directTableExists('direct_orders'),
    directTableExists('direct_entitlement_ledger'),
  ]);
  const oldPack = hasEntitlements
    ? sql`OR EXISTS (
    SELECT 1 FROM direct_entitlement_ledger p
    WHERE p.author_id = o.author_id AND p.kind = 'pack' AND p.action_id = o.id::text
  )`
    : sql``;
  const directUsage = hasOrders
    ? sql`
      UNION ALL
      SELECT ${direct.bucket}, CASE product
        WHEN 'ebook' THEN 'eBookGeneration'
        WHEN 'premium_ebook' THEN 'eBookGeneration'
        WHEN 'audiobook' THEN 'audioBookGeneration'
        WHEN 'print' THEN 'printOrder'
        WHEN 'self_print' THEN 'selfPrinting'
        WHEN 'text_edits' THEN 'textEditPack'
        WHEN 'image_edits' THEN 'imageEditPack'
      END, count(*), 0::bigint, sum(price_cents), count(*) FILTER (WHERE is_free), 0::bigint
      FROM direct_orders o CROSS JOIN LATERAL (
        SELECT coalesce((to_jsonb(o)->>'consumed_at')::timestamptz, CASE
          WHEN o.status IN ('consumed','refunded') AND (o.status = 'consumed' OR o.action_id IS NOT NULL ${oldPack})
          THEN o.captured_at END) AS at
      ) ordered
      WHERE ordered.at IS NOT NULL AND ${direct.filter}
      GROUP BY 1, 2
    `
    : sql``;
  const editUsage = hasEntitlements
    ? sql`
    UNION ALL
    SELECT ${edit.bucket}, CASE WHEN e.product = 'image_edit' THEN 'imageEdit' ELSE 'textEdit' END,
      count(*), 0::bigint, 0::bigint,
      count(*) FILTER (WHERE e.free_image_edits < 0 OR e.free_text_edits < 0), 0::bigint
    FROM direct_entitlement_ledger e
    WHERE e.kind = 'spend' AND e.product IN ('image_edit','text_edit','translation') AND ${edit.filter}
      AND NOT EXISTS (SELECT 1 FROM direct_entitlement_ledger r
        WHERE r.author_id = e.author_id AND r.action_id = e.action_id AND r.kind = 'release')
    GROUP BY 1, 2
  `
    : sql``;
  const reward = reportingTime(window, sql`terminal_at`);
  const { rows } = await getMythoriaDb().execute<{
    bucket_start: string | Date;
    event_type: ServiceUsageEventType;
    actions: string;
    credits: string;
    order_value_cents: string;
    free_actions: string;
    survey_gifts: string;
  }>(sql`
    SELECT bucket_start, event_type, sum(actions) AS actions, sum(credits) AS credits,
      sum(order_value_cents) AS order_value_cents, sum(free_actions) AS free_actions,
      sum(survey_gifts) AS survey_gifts
    FROM (
      SELECT ${legacy.bucket} AS bucket_start, credit_event_type::text AS event_type,
        count(*) AS actions, -sum(amount) AS credits, 0::bigint AS order_value_cents,
        0::bigint AS free_actions, 0::bigint AS survey_gifts
      FROM credit_ledger
      WHERE amount < 0 AND ${legacy.filter}
        AND credit_event_type::text IN (
          ${sql.join(
            LEGACY_SERVICE_USAGE_EVENT_TYPES.map((type) => sql`${type}`),
            sql`, `,
          )}
        )
      GROUP BY 1, 2
      ${directUsage}
      ${editUsage}
      UNION ALL
      SELECT ${reward.bucket}, CASE WHEN action_type = 'audiobook' THEN 'audioBookGeneration' ELSE 'selfPrinting' END,
        count(*), 0::bigint, 0::bigint, 0::bigint, count(*)
      FROM product_generation_requests
      WHERE status = 'completed' AND funding_source = 'survey_reward' AND terminal_at IS NOT NULL
        AND action_type IN ('audiobook','self_print') AND ${reward.filter}
      GROUP BY 1, 2
    ) usage
    GROUP BY 1, 2
    ORDER BY 1, 2
  `);
  const usage = rows.map((row) => ({
    bucketStart: new Date(row.bucket_start).toISOString(),
    eventType: row.event_type,
    actionCount: Number(row.actions),
    creditsSpent: Number(row.credits),
    orderValueCents: Number(row.order_value_cents),
    freeActions: Number(row.free_actions),
    surveyGifts: Number(row.survey_gifts),
  }));
  return {
    range,
    granularity: window.granularity,
    ...reportingBounds(window, usage),
    rows: usage,
  };
}

export async function queryWalletGrants(
  window: ResolvedStatisticsWindow,
  range: AnalyticsAggregationRange,
): Promise<WalletGrantsAggregation> {
  const { bucket, filter } = reportingTime(window, sql`created_at`);
  const buckets = (await directTableExists('direct_wallet_ledger'))
    ? (
        await getMythoriaDb().execute<{
          bucket_start: string | Date;
          grants: string;
          vouchers: string;
          releases: string;
          refund_to_balance: string;
          forfeits: string;
        }>(sql`
          SELECT ${bucket} AS bucket_start,
            coalesce(sum(amount_cents) FILTER (WHERE kind = 'grant'), 0) AS grants,
            coalesce(sum(amount_cents) FILTER (WHERE kind = 'grant' AND idempotency_key LIKE 'voucher:%'), 0) AS vouchers,
            coalesce(sum(amount_cents) FILTER (WHERE kind = 'release'), 0) AS releases,
            coalesce(sum(amount_cents) FILTER (WHERE kind = 'refund_to_balance'), 0) AS refund_to_balance,
            -coalesce(sum(amount_cents) FILTER (WHERE kind = 'forfeit'), 0) AS forfeits
          FROM direct_wallet_ledger
          WHERE kind IN ('grant','release','refund_to_balance','forfeit') AND ${filter}
          GROUP BY 1
          ORDER BY 1
        `)
      ).rows.map((row) => ({
        bucketStart: new Date(row.bucket_start).toISOString(),
        walletGrantCents: Number(row.grants),
        voucherGrantCents: Number(row.vouchers),
        walletReleaseCents: Number(row.releases),
        refundToBalanceCents: Number(row.refund_to_balance),
        walletForfeitCents: Number(row.forfeits),
      }))
    : [];
  return { range, granularity: window.granularity, ...reportingBounds(window, buckets), buckets };
}
