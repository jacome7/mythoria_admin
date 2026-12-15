import { sql } from 'drizzle-orm';
import { getMythoriaDb, getWorkflowsDb } from '@/db';
import type {
  CohortMetrics,
  MarketingCashRow,
  MarketingMetric,
  MarketingWindow,
} from '@/lib/analytics/marketing';
import { summarizeContribution } from '@/lib/analytics/marketing';

export function marketingBounds(window: MarketingWindow) {
  return {
    start: sql`${window.startDate + 'T00:00:00Z'}::timestamptz`,
    end: sql`least(${window.endDateExclusive + 'T00:00:00Z'}::timestamptz, ${window.asOf.toISOString()}::timestamptz)`,
    asOf: sql`${window.asOf.toISOString()}::timestamptz`,
  };
}

// Cash is a payment_order fact in both billing models. Historical manual confirmations can
// lack completed_at, but have a committed payment_completed event.
export function marketingCashCtes(
  end: ReturnType<typeof marketingBounds>['end'],
  authors = sql`true`,
) {
  return sql`
    customer_orders AS (
      SELECT p.*,
        p.metadata->'stripe' AS stripe,
        p.metadata->'direct' AS direct,
        coalesce(p.metadata->>'paymentMethod', '') = 'mbway' AND p.provider = 'other' AS manual_mbway
      FROM payment_orders p
      WHERE p.created_at < ${end}
        AND (${authors})
        AND (p.metadata#>>'{stripe,livemode}') IS DISTINCT FROM 'false'
        AND NOT EXISTS (
          SELECT 1 FROM payment_events evidence
          WHERE evidence.order_id = p.order_id
            AND evidence.event_type = 'webhook_received'
            AND evidence.created_at < ${end}
            AND coalesce(evidence.data#>>'{session,livemode}', evidence.data->>'livemode') = 'false'
        )
    ),
    checkouts AS (
      SELECT o.order_id, o.author_id, min(e.created_at) AS started_at
      FROM customer_orders o JOIN payment_events e USING (order_id)
      WHERE NOT o.manual_mbway AND e.event_type = 'payment_initiated' AND e.created_at < ${end}
        AND e.data->>'checkoutSessionId' IS NOT NULL
      GROUP BY o.order_id, o.author_id
    ),
    paid_candidates AS (
      SELECT o.*,
        coalesce(o.completed_at, legacy.completed_at) AS paid_at,
        coalesce(CASE WHEN jsonb_typeof(o.stripe->'amountTotal') = 'number'
                      THEN (o.stripe->>'amountTotal')::bigint END, o.amount) AS gross,
        upper(o.currency) AS iso_currency,
        CASE WHEN jsonb_typeof(o.stripe#>'{totalDetails,amount_tax}') = 'number'
             THEN (o.stripe#>>'{totalDetails,amount_tax}')::bigint END AS tax,
        CASE WHEN jsonb_typeof(o.stripe#>'{totalDetails,amount_shipping}') = 'number'
             THEN (o.stripe#>>'{totalDetails,amount_shipping}')::bigint END AS shipping,
        CASE WHEN upper(o.stripe->>'feeCurrency') = upper(o.currency)
               AND jsonb_typeof(o.stripe->'feeCents') = 'number'
             THEN (o.stripe->>'feeCents')::bigint END AS fee
      FROM customer_orders o
      LEFT JOIN LATERAL (
        SELECT min(created_at) AS completed_at
        FROM payment_events e
        WHERE o.completed_at IS NULL AND e.order_id = o.order_id AND e.event_type = 'payment_completed'
          AND e.created_at < ${end}
        HAVING count(DISTINCT e.created_at) = 1
      ) legacy ON o.completed_at IS NULL
    ),
    paid AS (
      SELECT p.*,
        row_number() OVER (PARTITION BY p.author_id ORDER BY p.paid_at, p.order_id) AS order_number
      FROM paid_candidates p WHERE p.paid_at < ${end} AND p.gross > 0
    )
  `;
}

export async function getCapturedPaymentsForAuthors(
  authorIds: readonly string[],
  asOf = new Date(),
) {
  if (!authorIds.length) return [];
  const authorFilter = sql`p.author_id IN (${sql.join(
    authorIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  )})`;
  const { rows } = await getMythoriaDb().execute<{
    order_id: string;
    author_id: string;
    paid_at: Date;
    email_campaign_recipient_id: string | null;
  }>(sql`
    WITH ${marketingCashCtes(sql`${asOf.toISOString()}::timestamptz`, authorFilter)}
    SELECT order_id, author_id, paid_at, email_campaign_recipient_id FROM paid
  `);
  return rows.map((row) => ({
    orderId: row.order_id,
    authorId: row.author_id,
    emailCampaignRecipientId: row.email_campaign_recipient_id,
    completedAt: new Date(row.paid_at),
  }));
}

// Canonical rows can overlap old charge snapshots. Only individual succeeded refunds with
// provider IDs are additive. Incomplete historical charge evidence remains explicit.
export function marketingRefundCtes(end: ReturnType<typeof marketingBounds>['end'], asOf = end) {
  return sql`
    refund_events AS (
      SELECT e.order_id, e.data, e.created_at
      FROM payment_events e JOIN paid p USING (order_id)
      WHERE e.event_type = 'refund_completed' AND e.created_at < ${asOf}
    ),
    refund_candidates AS (
      SELECT e.order_id, e.data->>'refundId' AS refund_id,
        (e.data->>'amountCents')::bigint AS amount,
        upper(e.data->>'currency') AS currency,
        (e.data->>'occurredAt')::timestamptz AS occurred_at,
        CASE WHEN e.data->>'taxCents' ~ '^[0-9]+$' THEN (e.data->>'taxCents')::bigint END AS tax,
        0 AS priority
      FROM refund_events e
      WHERE e.data->>'recordType' = 'settled_refund' AND e.data->>'refundId' IS NOT NULL
        AND e.data->>'amountCents' ~ '^[0-9]+$'
        AND e.data->>'occurredAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
      UNION ALL
      SELECT e.order_id, item->>'id', (item->>'amount')::bigint, upper(item->>'currency'),
        to_timestamp((item->>'created')::double precision), NULL, 1
      FROM refund_events e CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(e.data#>'{charge,refunds,data}') = 'array'
             THEN e.data#>'{charge,refunds,data}' ELSE '[]'::jsonb END
      ) item
      WHERE item->>'status' = 'succeeded' AND item->>'id' IS NOT NULL
        AND item->>'amount' ~ '^[0-9]+$' AND item->>'created' ~ '^[0-9]+$'
    ),
    refunds AS (
      SELECT DISTINCT ON (r.order_id, r.refund_id) r.*
      FROM refund_candidates r
      WHERE r.amount > 0 AND r.occurred_at < ${end}
      ORDER BY r.order_id, r.refund_id, r.priority, r.occurred_at
    ),
    ambiguous_refunds AS (
      SELECT DISTINCT e.order_id, e.created_at
      FROM refund_events e JOIN paid p USING (order_id)
      WHERE CASE WHEN e.data->>'recordType' = 'settled_refund' THEN
        NOT EXISTS (SELECT 1 FROM refunds r WHERE r.order_id = e.order_id AND r.refund_id = e.data->>'refundId'
          AND r.currency = p.iso_currency)
      ELSE
        (
          jsonb_typeof(e.data#>'{charge,refunds,data}') IS DISTINCT FROM 'array'
          OR e.data#>'{charge,refunds,data}' = '[]'::jsonb
          OR e.data#>>'{charge,refunds,has_more}' = 'true'
        )
        AND NOT (
          e.data#>>'{charge,amount_refunded}' ~ '^[0-9]+$'
          AND coalesce((SELECT sum(r.amount) FROM refunds r WHERE r.order_id = e.order_id
            AND r.currency = p.iso_currency AND r.occurred_at <= e.created_at), 0)
            = CASE WHEN e.data#>>'{charge,amount_refunded}' ~ '^[0-9]+$'
                   THEN (e.data#>>'{charge,amount_refunded}')::bigint END
        )
      END
    )
  `;
}

interface BusinessRow extends Record<string, unknown> {
  latest: CohortMetrics;
  mature: CohortMetrics;
  cash: MarketingCashRow[];
  activity: MarketingMetric[];
}

export function businessQuery(window: MarketingWindow, withDirectOrders = false) {
  const { start, end, asOf } = marketingBounds(window);
  const directActivity = withDirectOrders
    ? sql`
    UNION ALL SELECT label, value FROM (
      SELECT
        count(*) FILTER (WHERE price_cents = 0) AS free,
        count(*) FILTER (WHERE price_cents > 0 AND stripe_cents = 0) AS balance_only,
        count(*) FILTER (WHERE stripe_cents > 0) AS external_cash
      FROM direct_orders
      WHERE status = 'consumed' AND captured_at >= ${start} AND captured_at < ${end}
    ) d CROSS JOIN LATERAL (VALUES
      ('Consumed direct orders captured at no charge', d.free),
      ('Consumed direct orders captured with balance only', d.balance_only),
      ('Consumed direct orders captured with new cash', d.external_cash)
    ) v(label, value)
  `
    : sql``;
  return sql`
    WITH ${marketingCashCtes(asOf)}, ${marketingRefundCtes(end, asOf)},
    cohort AS (
      SELECT author_id, created_at, created_at + interval '168 hours' AS mature_at
      FROM authors WHERE created_at >= ${start} AND created_at < ${end}
    ),
    cohort_modes AS (SELECT unnest(ARRAY['latest', 'mature']) AS mode),
    drafts AS (
      SELECT story_id, author_id, created_at FROM stories
      WHERE features->>'isCopy' IS DISTINCT FROM 'true'
    ),
    funnel AS (
      SELECT modes.mode, jsonb_build_object(
        'registrations', count(c.author_id),
        'creators', count(c.author_id) FILTER (WHERE a.drafts > 0),
        'completers', count(c.author_id) FILTER (WHERE b.stories > 0),
        'completedStories', coalesce(sum(b.stories), 0),
        'checkoutAuthors', count(c.author_id) FILTER (WHERE d.checkouts > 0),
        'checkouts', coalesce(sum(d.checkouts), 0),
        'firstPayers', count(c.author_id) FILTER (WHERE f.first_paid)) AS metrics
      FROM cohort_modes modes
      LEFT JOIN cohort c ON modes.mode = 'latest' OR c.mature_at <= ${asOf}
      CROSS JOIN LATERAL (SELECT CASE WHEN modes.mode = 'mature' THEN c.mature_at ELSE ${asOf} END AS till) t
      CROSS JOIN LATERAL (
        SELECT count(*) AS drafts FROM drafts s
        WHERE s.author_id = c.author_id AND s.created_at >= c.created_at AND s.created_at < t.till
      ) a
      CROSS JOIN LATERAL (
        SELECT count(DISTINCT story_id) AS stories FROM story_generation_requests g
        WHERE g.author_id = c.author_id AND g.terminal_at >= c.created_at AND g.terminal_at < t.till
          AND g.status = 'completed'
      ) b
      CROSS JOIN LATERAL (
        SELECT count(*) AS checkouts FROM checkouts q
        WHERE q.author_id = c.author_id AND q.started_at >= c.created_at AND q.started_at < t.till
      ) d
      CROSS JOIN LATERAL (
        SELECT EXISTS(SELECT 1 FROM paid p WHERE p.author_id = c.author_id AND p.order_number = 1
          AND p.paid_at >= c.created_at AND p.paid_at < t.till) AS first_paid
      ) f
      GROUP BY modes.mode
    ),
    currencies AS (
      SELECT iso_currency FROM paid WHERE paid_at >= ${start} AND paid_at < ${end}
      UNION SELECT p.iso_currency FROM paid p JOIN refunds r USING (order_id)
        WHERE r.occurred_at >= ${start} AND r.occurred_at < ${end}
      UNION SELECT p.iso_currency FROM paid p JOIN ambiguous_refunds r USING (order_id)
        WHERE r.created_at >= ${start} AND r.created_at < ${end}
      UNION SELECT p.iso_currency FROM paid p JOIN cohort c USING (author_id) WHERE p.paid_at >= c.created_at
    ),
    cash AS (
      SELECT currencies.iso_currency AS currency, p.*, r.*, c.cohort_gross
      FROM currencies
      CROSS JOIN LATERAL (
        SELECT count(*) AS cash_orders,
          count(*) FILTER (WHERE order_number = 1) AS first_payers,
          count(*) FILTER (WHERE order_number > 1) AS repeat_orders,
          count(*) FILTER (WHERE (stripe->>'livemode') IS NULL AND NOT manual_mbway) AS unclassified_orders,
          coalesce(sum(gross), 0) AS gross_cents
        FROM paid WHERE iso_currency = currencies.iso_currency AND paid_at >= ${start} AND paid_at < ${end}
      ) p
      CROSS JOIN LATERAL (
        SELECT count(*) AS refund_count, CASE WHEN bool_or(r.currency IS DISTINCT FROM currencies.iso_currency)
          OR EXISTS (SELECT 1 FROM ambiguous_refunds a JOIN paid p USING (order_id)
            WHERE p.iso_currency = currencies.iso_currency AND a.created_at >= ${start} AND a.created_at < ${end})
          THEN NULL ELSE coalesce(sum(r.amount), 0) END AS refund_total
        FROM refunds r JOIN paid p USING (order_id)
        WHERE p.iso_currency = currencies.iso_currency AND r.occurred_at >= ${start} AND r.occurred_at < ${end}
      ) r
      CROSS JOIN LATERAL (
        SELECT coalesce(sum(p.gross), 0) AS cohort_gross FROM paid p JOIN cohort c USING (author_id)
        WHERE p.iso_currency = currencies.iso_currency AND p.paid_at >= c.created_at
      ) c
    ),
    activity AS (
      SELECT label, value FROM (VALUES
        ('Registrations', (SELECT count(*) FROM cohort)),
        ('Drafts created', (SELECT count(*) FROM drafts WHERE created_at >= ${start} AND created_at < ${end})),
        ('Generation requests', (SELECT count(*) FROM story_generation_requests WHERE created_at >= ${start} AND created_at < ${end})),
        ('Successful generation runs', (SELECT count(*) FROM story_generation_requests WHERE status = 'completed' AND terminal_at >= ${start} AND terminal_at < ${end})),
        ('Failed generation runs', (SELECT count(*) FROM story_generation_requests WHERE status = 'failed' AND terminal_at >= ${start} AND terminal_at < ${end})),
        ('Share links created', (SELECT count(*) FROM share_links WHERE created_at >= ${start} AND created_at < ${end})),
        ('Audiobook requests', (SELECT count(*) FROM product_generation_requests WHERE action_type = 'audiobook_generation' AND created_at >= ${start} AND created_at < ${end})),
        ('Audiobooks completed', (SELECT count(*) FROM product_generation_requests WHERE action_type = 'audiobook_generation' AND status = 'completed' AND terminal_at >= ${start} AND terminal_at < ${end})),
        ('Print-ready PDF requests', (SELECT count(*) FROM product_generation_requests WHERE action_type = 'self_print' AND created_at >= ${start} AND created_at < ${end})),
        ('Print-ready PDFs completed', (SELECT count(*) FROM product_generation_requests WHERE action_type = 'self_print' AND status = 'completed' AND terminal_at >= ${start} AND terminal_at < ${end})),
        ('Survey-funded audiobook or PDF requests', (SELECT count(*) FROM product_generation_requests WHERE funding_source = 'survey_reward' AND created_at >= ${start} AND created_at < ${end})),
        ('Historically credit-funded audiobook or PDF requests', (SELECT count(*) FROM product_generation_requests WHERE funding_source = 'credits' AND created_at >= ${start} AND created_at < ${end})),
        ('Direct-funded audiobook or PDF requests', (SELECT count(*) FROM product_generation_requests WHERE funding_source = 'direct_payment' AND created_at >= ${start} AND created_at < ${end})),
        ('Print orders', (SELECT count(*) FROM print_requests WHERE requested_at >= ${start} AND requested_at < ${end}
          AND NOT (coalesce(printing_options, '{}'::jsonb) ? 'staffProofRevision')
          AND coalesce(printing_options->>'adminPrintOrder', '') <> 'true'
          AND coalesce(printing_options->>'orderKind', '') NOT IN ('staff_proof','admin_order'))),
        ('Staff proofs and Admin print orders', (SELECT count(*) FROM print_requests
          WHERE requested_at >= ${start} AND requested_at < ${end} AND (
            printing_options ? 'staffProofRevision' OR printing_options->>'adminPrintOrder' = 'true'
            OR printing_options->>'orderKind' IN ('staff_proof', 'admin_order')
          ))),
        ('Checkouts', (SELECT count(*) FROM checkouts WHERE started_at >= ${start} AND started_at < ${end})),
        ('Checkout sessions with unverified historical start', (SELECT count(*) FROM customer_orders o
          WHERE o.created_at >= ${start} AND o.created_at < ${end} AND NOT o.manual_mbway AND o.provider = 'stripe'
            AND o.provider_order_id LIKE 'cs%' AND NOT EXISTS (SELECT 1 FROM checkouts q WHERE q.order_id = o.order_id)))
      ) row(label, value)
      ${directActivity}
    )
    SELECT (SELECT metrics FROM funnel WHERE mode = 'latest') AS latest,
      (SELECT metrics FROM funnel WHERE mode = 'mature') AS mature,
      (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'currency', currency, 'cashOrders', cash_orders, 'firstPayers', first_payers, 'repeatOrders', repeat_orders,
        'unclassifiedOrders', unclassified_orders, 'grossCents', gross_cents, 'refundCount', refund_count,
        'paidRefundsCents', refund_total, 'cohortGrossCents', cohort_gross
      ) ORDER BY currency), '[]'::jsonb) FROM cash) AS cash,
      (SELECT jsonb_agg(to_jsonb(activity)) FROM activity) AS activity
  `;
}

interface TrafficRow extends Record<string, unknown> {
  surface: string;
  requests: number;
  firstDate: string;
  lastDate: string;
}

export async function getMarketingBusiness(window: MarketingWindow) {
  const result = await getMythoriaDb().transaction(
    async (db) => {
      await db.execute(sql`set local statement_timeout = '12s'`);
      const tables = await db.execute<{ direct: boolean }>(sql`
        select to_regclass('direct_orders') is not null as direct
      `);
      const { rows } = await db.execute<BusinessRow>(businessQuery(window, tables.rows[0]?.direct));
      return rows[0];
    },
    { accessMode: 'read only', isolationLevel: 'repeatable read' },
  );
  return result;
}

export async function getMarketingTraffic(window: MarketingWindow) {
  try {
    const { rows } = await getMythoriaDb().execute<TrafficRow>(sql`
      SELECT surface, sum(count)::float8 AS requests, min(day)::text AS "firstDate", max(day)::text AS "lastDate"
      FROM anonymous_analytics_daily
      WHERE day >= ${window.startDate}::date AND day < ${window.endDateExclusive}::date
        AND ((category = 'request' AND outcome = 'observed')
          OR (category = 'coverage' AND surface = 'document_requests' AND outcome = 'enabled'))
      GROUP BY surface ORDER BY requests DESC, surface
    `);
    return {
      surfaces: rows.filter((row) => row.surface !== 'document_requests'),
      coverageDays: rows.find((row) => row.surface === 'document_requests')?.requests ?? null,
    };
  } catch {
    console.error('Marketing request totals unavailable');
    return null;
  }
}

interface CostOrder extends Record<string, unknown> {
  gross: number;
  tax: number | null;
  fee: number | null;
  refundExTax: number | null;
  product: string;
  actionId: string | null;
  storyId: string | null;
  printCost: number | null;
}

export function contributionOrdersQuery(window: MarketingWindow) {
  const { start, end, asOf } = marketingBounds(window);
  return sql`
      WITH ${marketingCashCtes(asOf)}, ${marketingRefundCtes(asOf)}
      SELECT p.gross::float8 AS gross, p.tax::float8 AS tax, p.fee::float8 AS fee,
        CASE WHEN ambiguous.order_id IS NOT NULL OR r.unknown_refund THEN NULL
             ELSE r.refund_ex_tax::float8 END AS "refundExTax",
        d.product, d.action_id AS "actionId", coalesce(g.story_id, pr.story_id, d.target_id) AS "storyId",
        round(cost.amount_eur * 100)::float8 AS "printCost"
      FROM paid p JOIN direct_orders d ON d.payment_order_id = p.order_id
      LEFT JOIN story_generation_requests g ON g.run_id = d.action_id
      LEFT JOIN LATERAL (
        SELECT id, story_id FROM print_requests p
        WHERE p.printing_options->>'directOrderId' = d.id::text
        AND p.requested_at < ${asOf}
        ORDER BY p.requested_at, p.id
        LIMIT 1
      ) pr ON d.product = 'print'
      LEFT JOIN print_fulfillment_costs cost ON cost.print_request_id = pr.id
        AND cost.job_created_at < ${asOf}
      LEFT JOIN (SELECT DISTINCT order_id FROM ambiguous_refunds) ambiguous USING (order_id)
      CROSS JOIN LATERAL (
        SELECT coalesce(bool_or(tax IS NULL OR currency IS DISTINCT FROM 'EUR'), false) AS unknown_refund,
          coalesce(sum(amount - tax), 0) AS refund_ex_tax
        FROM refunds WHERE order_id = p.order_id
      ) r
      WHERE p.iso_currency = 'EUR' AND p.paid_at >= ${start} AND p.paid_at < ${end}
    `;
}

export async function getMarketingContribution(window: MarketingWindow, cashOrders: number) {
  if (!cashOrders) return summarizeContribution([], 0);
  const { asOf } = marketingBounds(window);
  try {
    const { rows } = await getMythoriaDb().execute<CostOrder>(contributionOrdersQuery(window));
    const runIds = [...new Set(rows.flatMap((row) => (row.actionId ? [row.actionId] : [])))];
    const runCosts = new Map<string, number>();
    if (runIds.length) {
      const usage = await getWorkflowsDb().execute<{
        billingId: string;
        storyId: string;
        cost: number;
      }>(sql`
        SELECT input_prompt_json->>'billingRunId' AS "billingId", story_id AS "storyId",
          round(sum(estimated_cost_in_euros) * 100)::float8 AS cost
        FROM token_usage_tracking
        WHERE input_prompt_json->>'billingRunId' IN (${sql.join(
          runIds.map((id) => sql`${id}`),
          sql`, `,
        )})
          AND created_at < ${asOf}
        GROUP BY 1, 2
        HAVING count(*) = count(estimated_cost_in_euros)
      `);
      for (const row of usage.rows) runCosts.set(`${row.billingId}:${row.storyId}`, row.cost);
    }
    return summarizeContribution(
      rows.map((row) => ({
        ...row,
        productCost:
          row.product === 'print'
            ? row.printCost
            : row.product === 'image_edits' || row.product === 'text_edits'
              ? null
              : (runCosts.get(`${row.actionId}:${row.storyId}`) ?? null),
      })),
      cashOrders,
    );
  } catch {
    console.error('Marketing contribution unavailable');
    return summarizeContribution([], cashOrders);
  }
}
