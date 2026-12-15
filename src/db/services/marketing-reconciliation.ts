import { sql } from 'drizzle-orm';
import { getMythoriaDb } from '@/db';
import type { MarketingWindow } from '@/lib/analytics/marketing';
import { marketingBounds, marketingCashCtes, marketingRefundCtes } from './marketing';

export interface MarketingReconciliationWindow extends MarketingWindow {
  ga4ActiveFrom?: Date;
  adsActiveFrom?: Date;
  includePurchases?: boolean;
}

export interface MarketingCoverageRow {
  destination: string;
  event: string;
  actual: number;
  eligible: number;
  unknownEligibility: number;
  suppressed: number;
  delivered: number;
  missing: number;
  failed: number;
  overdue: number;
  duplicate: number;
  missingSession: number;
}

export interface MarketingExpectedPurchase {
  transactionId: string;
  currency: string;
  valueCents: number | null;
  taxCents: number | null;
  shippingCents: number | null;
  clientId: string | null;
  sessionId: string | null;
  campaign: string | null;
  eligible: boolean;
  delivered: boolean;
  occurredAt: string;
}

interface MarketingReconciliationResult extends Record<string, unknown> {
  coverage: MarketingCoverageRow[];
  purchases: MarketingExpectedPurchase[];
}

export function reconciliationQuery(window: MarketingReconciliationWindow, signupHandoff: boolean) {
  const { start, end, asOf } = marketingBounds(window);
  // The handoff table and the grant columns were introduced together by WebApp 0062.
  const grantChecks = signupHandoff
    ? sql`
          WHEN d.destination = 'ChatGPT Ads' AND r.advertising_revoked_at <= a.occurred_at THEN false
          WHEN a.grant_version IS NOT NULL AND (
            a.grant_version IS DISTINCT FROM r.consent_version::text
            OR a.granted_at IS DISTINCT FROM to_char(r.consent_choice_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            OR r.consent_choice_at > a.occurred_at
          ) THEN false`
    : sql`WHEN a.grant_version IS NOT NULL THEN NULL`;
  const privatePurchases =
    window.includePurchases === false
      ? sql`'[]'::jsonb`
      : sql`(SELECT coalesce(jsonb_agg(jsonb_build_object(
          'transactionId', operation_id, 'currency', currency, 'valueCents', value_cents, 'taxCents', tax,
          'shippingCents', shipping, 'clientId', client_id, 'sessionId', session_id, 'campaign', campaign,
          'eligible', coalesce(eligible, false), 'delivered', delivered > 0, 'occurredAt', occurred_at
        ) ORDER BY occurred_at, operation_id), '[]'::jsonb)
          FROM observations WHERE event = 'purchase' AND destination = 'GA4')`;
  const signupEvidence = signupHandoff
    ? sql`LEFT JOIN LATERAL (
        SELECT h.attribution_id, h.consent, h.client_id, h.session_id, h.occurred_at AS captured_at
        FROM analytics_signup_handoffs h
        WHERE h.author_id = a.author_id AND h.consumed_at < ${asOf}
          AND h.occurred_at <= a.created_at AND h.expires_at > a.created_at
        ORDER BY h.consumed_at, h.handoff_id LIMIT 1
      ) h ON true`
    : sql`LEFT JOIN (
        SELECT NULL::uuid AS attribution_id, NULL::jsonb AS consent, NULL::text AS client_id,
          NULL::bigint AS session_id, NULL::timestamptz AS captured_at
      ) h ON true`;
  return sql`
    WITH ${marketingCashCtes(end)}, ${marketingRefundCtes(end, asOf)},
    -- A business total can use a legacy order amount. GA requires provider evidence.
    purchase_amounts AS (
      SELECT p.order_id, p.paid_at, p.tax, p.shipping,
        CASE WHEN jsonb_typeof(p.stripe->'amountTotal') = 'number'
          AND p.tax >= 0 AND p.shipping >= 0 AND p.tax + p.shipping <= p.gross
          AND coalesce(upper(p.stripe->>'currency'), p.iso_currency) = p.iso_currency
          AND (p.credit_bundle->>'directProduct' IS NULL OR (
            p.iso_currency = 'EUR' AND p.gross = p.amount
            AND p.credit_bundle->>'directProduct' IN
              ('ebook', 'premium_ebook', 'audiobook', 'self_print', 'image_edits', 'text_edits', 'print')
            AND NOT (p.credit_bundle->>'directProduct' = 'print'
              AND p.direct->>'delivery' IS NOT DISTINCT FROM 'ground' AND p.shipping = 0)
          ))
          THEN p.gross - p.tax - p.shipping END AS value_cents
      FROM paid p
    ),
    actual AS (
      SELECT 'sign_up'::text AS event, a.author_id, a.created_at AS occurred_at, a.author_id::text AS operation_id,
        'sign_up:sha256:' || encode(sha256(convert_to('sign_up:' || a.clerk_user_id, 'UTF8')), 'hex') AS ga_key,
        'registration_completed'::text AS ads_event, 'signup_' || a.clerk_user_id AS ads_key,
        h.attribution_id::text AS receipt, h.client_id, h.session_id::text AS session_id,
        h.consent->>'analyticsStorage' AS analytics, h.consent->>'adUserData' AS advertising,
        h.captured_at IS NOT NULL AS frozen, false AS unsupported,
        NULL::text AS currency, NULL::bigint AS value_cents, NULL::bigint AS tax,
        NULL::bigint AS shipping, NULL::text AS campaign, NULL::text AS grant_version,
        NULL::text AS granted_at, false AS legacy_purchase, NULL::timestamptz AS order_created_at
      FROM authors a ${signupEvidence}
      WHERE a.created_at >= ${start} AND a.created_at < ${end}
      UNION ALL
      SELECT CASE kind WHEN 'request' THEN 'story_generation_requested' ELSE 'story_generation_completed' END,
        g.author_id, e.occurred, g.run_id::text,
        CASE kind WHEN 'request' THEN 'story:' || g.run_id || ':requested' ELSE 'story_generation_completed:' || g.run_id END,
        CASE kind WHEN 'request' THEN 'lead_created' ELSE 'story_generated' END,
        CASE kind WHEN 'request' THEN 'story_' || g.run_id ELSE 'story_generated_' || g.run_id END,
        g.attribution_id::text, g.client_id, g.session_id::text,
        g.consent->>'analyticsStorage', g.consent->>'adUserData', g.consent IS NOT NULL, false,
        NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL
      FROM story_generation_requests g CROSS JOIN LATERAL (VALUES
        ('request', g.created_at), ('completion', CASE WHEN g.status = 'completed' THEN g.terminal_at END)
      ) e(kind, occurred)
      WHERE e.occurred >= ${start} AND e.occurred < ${end}
      UNION ALL
      SELECT CASE g.action_type WHEN 'self_print' THEN 'self_print_' ELSE 'audiobook_generation_' END || e.kind,
        g.author_id, e.occurred, g.run_id::text,
        (CASE g.action_type WHEN 'self_print' THEN 'self_print_' ELSE 'audiobook_generation_' END || e.kind || ':' || g.run_id),
        NULL, NULL, g.attribution_id::text, g.client_id, g.session_id::text,
        g.consent->>'analyticsStorage', g.consent->>'adUserData', g.consent IS NOT NULL, false,
        NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL
      FROM product_generation_requests g CROSS JOIN LATERAL (VALUES
        ('requested', g.queued_at), ('completed', CASE WHEN g.status = 'completed' THEN g.terminal_at END),
        ('failed', CASE WHEN g.status = 'failed' THEN g.terminal_at END)
      ) e(kind, occurred)
      WHERE e.occurred >= ${start} AND e.occurred < ${end}
      UNION ALL
      SELECT e.event, o.author_id, e.occurred, e.operation_id,
        e.event || ':' || e.operation_id, e.ads_event, e.ads_key,
        o.metadata#>>'{analytics,attribution_id}', o.metadata#>>'{analytics,client_id}', o.metadata#>>'{analytics,session_id}',
        o.metadata#>>'{analytics,analytics_storage}', o.metadata#>>'{analytics,ad_user_data}',
        coalesce(o.metadata#>>'{analytics,consent_version}' ~ '^[1-9][0-9]*$'
          AND o.metadata#>>'{analytics,consent_granted_at}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
          AND o.metadata#>>'{analytics,captured_at}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T', false),
        o.manual_mbway, upper(o.currency), e.value_cents, e.tax, e.shipping,
        coalesce(o.metadata#>>'{analytics,latest_campaign,campaign_name}', o.metadata#>>'{analytics,first_campaign,campaign_name}'),
        o.metadata#>>'{analytics,consent_version}', o.metadata#>>'{analytics,consent_granted_at}',
        e.event = 'purchase' AND o.credit_bundle->>'directProduct' IS NULL, o.created_at
      FROM customer_orders o
      JOIN LATERAL (
        SELECT 'begin_checkout'::text AS event, q.started_at AS occurred,
          o.order_id::text AS operation_id, 'checkout_started'::text AS ads_event, 'checkout_' || o.order_id AS ads_key,
          NULL::bigint AS value_cents, NULL::bigint AS tax, NULL::bigint AS shipping
        FROM checkouts q WHERE q.order_id = o.order_id
        UNION ALL
        SELECT 'purchase', p.paid_at, p.order_id::text, 'order_created', 'order_' || p.order_id,
          p.value_cents, p.tax, p.shipping
        FROM purchase_amounts p WHERE p.order_id = o.order_id
        UNION ALL
        SELECT 'refund', r.occurred_at, r.refund_id, NULL, NULL, allocation.net, r.tax, allocation.shipping
        FROM refunds r JOIN purchase_amounts p USING (order_id)
        LEFT JOIN LATERAL (
          SELECT (f.data->>'netCents')::bigint AS net, (f.data->>'shippingCents')::bigint AS shipping
          FROM refund_events f WHERE f.order_id = r.order_id AND p.value_cents IS NOT NULL
            AND f.data->>'recordType' = 'settled_refund' AND f.data->>'refundId' = r.refund_id
            AND CASE WHEN f.data->>'netCents' ~ '^[0-9]+$' AND f.data->>'shippingCents' ~ '^[0-9]+$'
              THEN (f.data->>'netCents')::bigint + (f.data->>'shippingCents')::bigint + r.tax = r.amount END
          ORDER BY f.created_at LIMIT 1
        ) allocation ON true
        WHERE r.order_id = o.order_id AND r.currency = upper(o.currency)
      ) e ON true
      WHERE e.occurred >= ${start} AND e.occurred < ${end}
    ),
    destinations AS (
      SELECT a.*, d.destination, d.expected_at, d.event_name,
        CASE
          WHEN a.unsupported OR a.analytics = 'denied' OR (d.destination = 'ChatGPT Ads' AND a.advertising = 'denied') THEN false
          WHEN d.expected_at IS NOT NULL AND a.occurred_at < d.expected_at THEN false
          WHEN d.destination = 'ChatGPT Ads' AND a.order_created_at < d.expected_at THEN false
          WHEN d.expected_at IS NULL OR NOT a.frozen OR a.analytics IS DISTINCT FROM 'granted'
            OR (d.destination = 'ChatGPT Ads' AND a.advertising IS DISTINCT FROM 'granted')
            OR a.receipt IS NULL OR a.client_id IS NULL OR a.session_id IS NULL THEN NULL
          WHEN NOT (a.client_id ~ '^[0-9]+[.][0-9]+$' AND a.session_id ~ '^[1-9][0-9]{0,12}$') THEN false
          WHEN CASE WHEN a.session_id ~ '^[1-9][0-9]{0,12}$'
            THEN a.session_id::bigint > extract(epoch FROM a.occurred_at) ELSE false END THEN false
          WHEN r.attribution_id IS NULL THEN NULL
          WHEN r.created_at > a.occurred_at OR r.revoked_at <= a.occurred_at
            OR r.expires_at <= a.occurred_at THEN false
          ${grantChecks}
          WHEN a.event IN ('begin_checkout', 'purchase', 'refund', 'sign_up')
            AND r.author_id IS DISTINCT FROM a.author_id THEN false
          -- Legacy Ads uses captured gross cash. Direct Ads and GA require the full split.
          WHEN a.event IN ('purchase', 'refund') AND a.value_cents IS NULL
            AND NOT (d.destination = 'ChatGPT Ads' AND a.legacy_purchase) THEN false
          ELSE true
        END AS eligible
      FROM actual a CROSS JOIN LATERAL (VALUES
        ('GA4', ${window.ga4ActiveFrom?.toISOString() ?? null}::timestamptz, a.event),
        ('ChatGPT Ads', ${window.adsActiveFrom?.toISOString() ?? null}::timestamptz, a.ads_event)
      ) d(destination, expected_at, event_name)
      LEFT JOIN analytics_attributions r ON r.attribution_id = CASE
        WHEN a.receipt ~ '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$'
        THEN a.receipt::uuid END AND (r.author_id IS NULL OR r.author_id = a.author_id)
      WHERE d.event_name IS NOT NULL
    ),
    observations AS (
      SELECT d.*, o.entries, o.delivered, o.suppressed, o.failed, o.available_at
      FROM destinations d
      CROSS JOIN LATERAL (
        SELECT count(*) AS entries, count(*) FILTER (WHERE delivered_at < ${asOf}) AS delivered,
          bool_or(skipped_at < ${asOf} AND reason IS NOT NULL) AS suppressed,
          bool_or(attempts > 0 AND last_error IS NOT NULL AND reason IS NULL AND delivered_at IS NULL) AS failed,
          max(available_at) AS available_at
        FROM (
          SELECT o.delivered_at, o.skipped_at, o.attempts, o.available_at, o.last_error,
            coalesce(to_jsonb(o)->>'suppression_reason',
              CASE WHEN o.attempts = 0 AND o.skipped_at IS NOT NULL THEN o.last_error END) AS reason
          FROM analytics_outbox o
          WHERE d.destination = 'GA4' AND o.event_name = d.event AND o.created_at < ${asOf}
            AND (o.dedupe_key = d.ga_key OR (d.event IN ('begin_checkout','purchase')
              AND o.params->>'transaction_id' = d.operation_id
              AND o.occurred_at >= ${start} AND o.occurred_at < ${end}))
          UNION ALL
          SELECT o.delivered_at, o.skipped_at, o.attempts, o.available_at, o.last_error,
            coalesce(to_jsonb(o)->>'suppression_reason',
              CASE WHEN o.attempts = 0 AND o.skipped_at IS NOT NULL THEN o.last_error END)
          FROM ad_conversion_outbox o
          WHERE d.destination = 'ChatGPT Ads' AND o.destination = 'openai' AND o.created_at < ${asOf}
            AND o.event_id = d.ads_key AND o.dedupe_name = d.event_name
        ) transport
      ) o
    ),
    coverage AS (
      SELECT destination, event_name AS event, count(*) AS actual,
        count(*) FILTER (WHERE eligible) AS eligible,
        count(*) FILTER (WHERE eligible IS NULL) AS unknown,
        count(*) FILTER (WHERE suppressed) AS suppressed,
        count(*) FILTER (WHERE delivered > 0) AS delivered,
        count(*) FILTER (WHERE eligible AND entries = 0) AS missing,
        count(*) FILTER (WHERE failed) AS failed,
        count(*) FILTER (WHERE eligible AND delivered = 0 AND NOT coalesce(suppressed, false)
          AND greatest(occurred_at, available_at)
            + CASE WHEN event_name IN ('purchase', 'order_created') THEN interval '15 minutes' ELSE interval '30 minutes' END
          < ${asOf}) AS overdue,
        count(*) FILTER (WHERE entries > 1 OR delivered > 1) AS duplicate,
        count(*) FILTER (WHERE analytics = 'granted' AND session_id IS NULL) AS missing_session
      FROM observations GROUP BY destination, event_name
    )
    SELECT
      (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'destination', destination, 'event', event, 'actual', actual, 'eligible', eligible, 'unknownEligibility', unknown,
        'suppressed', suppressed, 'delivered', delivered, 'missing', missing, 'failed', failed,
        'overdue', overdue, 'duplicate', duplicate, 'missingSession', missing_session
      ) ORDER BY destination, event), '[]'::jsonb) FROM coverage) AS coverage,
      ${privatePurchases} AS purchases
  `;
}

export async function getMarketingLocalReconciliation(window: MarketingReconciliationWindow) {
  try {
    return await getMythoriaDb().transaction(
      async (db) => {
        await db.execute(sql`set local statement_timeout = '20s'`);
        const tables = await db.execute<{ signup: boolean }>(sql`
          select to_regclass('analytics_signup_handoffs') is not null as signup
        `);
        const { rows } = await db.execute<MarketingReconciliationResult>(
          reconciliationQuery(window, tables.rows[0]?.signup ?? false),
        );
        return rows[0] ?? null;
      },
      { accessMode: 'read only', isolationLevel: 'repeatable read' },
    );
  } catch {
    console.error('Marketing reconciliation unavailable');
    return null;
  }
}
