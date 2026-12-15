/** @jest-environment node */
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { getMythoriaDb } from '@/db';
import {
  queryRevenueSnapshot,
  queryServiceUsage,
  queryWalletGrants,
} from '@/db/services/paymentReporting';
import { saveEuroPromotion } from '@/db/services/euro-promotions';
import { getCapturedPaymentsForAuthors } from '@/db/services/marketing';
import { resolveStatisticsWindow } from '@/lib/analytics/statisticsWindow';

jest.mock('@/db', () => ({ getMythoriaDb: jest.fn() }));

const url = process.env.ADMIN_EURO_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
integration('euro reporting and promotion contracts on PostgreSQL', () => {
  const author = randomUUID();
  const schema = 'eur_fixture_' + randomUUID().replace(/-/g, '');
  const range = resolveStatisticsWindow({ startDate: '2026-12-15', endDate: '2026-12-15' });
  let client: Pool;
  beforeAll(async () => {
    const target = new URL(url!);
    if (
      target.protocol !== 'postgresql:' ||
      target.hostname !== '127.0.0.1' ||
      !target.port ||
      target.pathname !== '/admin_eur_test' ||
      target.search ||
      target.hash
    ) {
      throw new Error(
        'Use an isolated admin_eur_test PostgreSQL database on loopback with an explicit port.',
      );
    }
    client = new Pool({ connectionString: url, max: 1 });
    await client.query('CREATE SCHEMA ' + schema);
    await client.query('SET search_path TO ' + schema);
    jest.mocked(getMythoriaDb).mockReturnValue(drizzle(client));
    await client.query(`
      CREATE TABLE payment_orders (order_id uuid PRIMARY KEY, author_id uuid NOT NULL,
        provider text, currency text, amount int, created_at timestamptz, completed_at timestamptz,
        metadata jsonb, email_campaign_recipient_id uuid);
      CREATE TABLE payment_events (order_id uuid, event_type text, created_at timestamptz, data jsonb);
      CREATE TABLE credit_ledger (credit_event_type text, amount int, created_at timestamptz);
      CREATE TABLE product_generation_requests (action_type text, status text, funding_source text, terminal_at timestamptz);
      CREATE TABLE promotion_codes (promotion_code_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL,
        type text NOT NULL DEFAULT 'partner', credit_amount int, amount_cents int,
        max_global_redemptions int, max_redemptions_per_user int, valid_from timestamptz, valid_until timestamptz,
        referrer_author_id uuid, metadata jsonb, active bool, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    `);
  });

  afterAll(async () => {
    if (!client) return;
    try {
      await client.query('DROP SCHEMA ' + schema + ' CASCADE');
    } finally {
      await client.end();
    }
  });

  it('handles a legacy-only interval before the direct tables are present', async () => {
    await client.query("INSERT INTO credit_ledger VALUES ('textEdit', -2, '2026-12-15T00:00:00Z')");
    const usage = await queryServiceUsage(range, 'custom');
    expect(usage.rows).toEqual([
      expect.objectContaining({ actionCount: 1, creditsSpent: 2, orderValueCents: 0 }),
    ]);
    expect((await queryWalletGrants(range, 'custom')).buckets).toEqual([]);
  });

  it('accounts for split captures, refunds, historical consumption and wallet movements once', async () => {
    const historicalPayment = randomUUID(),
      splitPayment = randomUUID(),
      testPayment = randomUUID();
    await client.query(`
      CREATE TABLE direct_orders (id uuid, author_id uuid, product text, action_id uuid, status text,
        price_cents int, is_free bool, captured_at timestamptz, consumed_at timestamptz);
      CREATE TABLE direct_wallet_ledger (kind text, idempotency_key text, amount_cents int, created_at timestamptz);
      CREATE TABLE direct_entitlement_ledger (author_id uuid, action_id text, kind text, product text, created_at timestamptz, free_text_edits int, free_image_edits int);
      INSERT INTO direct_orders VALUES
        (gen_random_uuid(), '${author}', 'print', gen_random_uuid(), 'refunded', 2700, false, '2026-12-14T20:00:00Z', '2026-12-15T00:00:00Z'),
        (gen_random_uuid(), '${author}', 'text_edits', NULL, 'consumed', 250, false, '2026-12-15T23:59:59.999Z', NULL),
        (gen_random_uuid(), '${author}', 'ebook', gen_random_uuid(), 'consumed', 0, true, '2026-12-15T12:00:00Z', NULL),
        (gen_random_uuid(), '${author}', 'ebook', gen_random_uuid(), 'consumed', 500, false, '2026-12-16T00:00:00Z', NULL);
      INSERT INTO direct_wallet_ledger VALUES
        ('grant', 'voucher:test', 375, '2026-12-15T00:00:00Z'),
        ('grant', 'admin:test', 125, '2026-12-15T00:00:00Z'),
        ('release', 'release:test', 450, '2026-12-15T00:00:00Z'),
        ('legacy_migration', 'legacy:test', 500, '2026-12-15T00:00:00Z'),
        ('refund_to_balance', 'convert:test', 100, '2026-12-15T00:00:00Z'),
        ('forfeit', 'close:test', -40, '2026-12-15T00:00:00Z');
      INSERT INTO direct_entitlement_ledger VALUES
        ('${author}', 'success', 'spend', 'image_edit', '2026-12-15T00:00:00Z', 0, -1),
        ('${author}', 'failure', 'spend', 'image_edit', '2026-12-15T00:00:00Z', 0, -1),
        ('${author}', 'failure', 'release', 'image_edit', '2026-12-15T00:00:00Z', 0, 1);
      INSERT INTO product_generation_requests VALUES ('audiobook', 'completed', 'survey_reward', '2026-12-15T00:00:00Z');
      INSERT INTO payment_orders VALUES
        ('${historicalPayment}', '${author}', 'other', 'EUR', 1000, '2026-12-14T00:00:00Z', NULL, '{"paymentMethod":"mbway"}', NULL),
        ('${splitPayment}', '${author}', 'stripe', 'EUR', 50, '2026-12-15T00:00:00Z', '2026-12-15T00:00:00Z', '{}', NULL),
        ('${testPayment}', '${author}', 'stripe', 'EUR', 900, '2026-12-15T00:00:00Z', '2026-12-15T00:00:00Z', '{"stripe":{"livemode":false}}', NULL);
      INSERT INTO payment_events VALUES
        ('${historicalPayment}', 'payment_completed', '2026-12-14T00:00:00Z', '{}'),
        ('${historicalPayment}', 'refund_completed', '2026-12-15T00:00:00Z',
          '{"recordType":"settled_refund","refundId":"synthetic","amountCents":300,"currency":"EUR","occurredAt":"2026-12-15T00:00:00Z"}'),
        ('${historicalPayment}', 'refund_completed', '2026-12-15T00:01:00Z',
          '{"recordType":"settled_refund","refundId":"synthetic","amountCents":300,"currency":"EUR","occurredAt":"2026-12-15T00:00:00Z"}');
    `);
    const cash = await queryRevenueSnapshot(range, 'custom');
    expect(cash.buckets).toEqual([
      expect.objectContaining({ revenueCents: 50, refundedCents: 300, transactions: 1 }),
    ]);
    const captured = await getCapturedPaymentsForAuthors(
      [author],
      new Date('2026-12-16T00:00:00Z'),
    );
    expect(captured.map((row) => row.orderId).sort()).toEqual(
      [historicalPayment, splitPayment].sort(),
    );
    const usage = await queryServiceUsage(range, 'custom');
    expect(usage.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventType: 'printOrder', orderValueCents: 2700 }),
        expect.objectContaining({ eventType: 'textEditPack', orderValueCents: 250 }),
        expect.objectContaining({ eventType: 'eBookGeneration', freeActions: 1, actionCount: 1 }),
        expect.objectContaining({ eventType: 'imageEdit', freeActions: 1, actionCount: 1 }),
        expect.objectContaining({ eventType: 'audioBookGeneration', surveyGifts: 1 }),
      ]),
    );
    expect((await queryWalletGrants(range, 'custom')).buckets).toEqual([
      expect.objectContaining({
        walletGrantCents: 500,
        voucherGrantCents: 375,
        walletReleaseCents: 450,
        refundToBalanceCents: 100,
        walletForfeitCents: 40,
      }),
    ]);
  });

  it('stores fractional promotions disabled and suspends old codes without changing their historic terms', async () => {
    const terms = {
      amountCents: 375,
      maxGlobalRedemptions: 100,
      maxRedemptionsPerUser: 1,
      validFrom: null,
      validUntil: null,
    };
    const created = (await saveEuroPromotion({ operation: 'create', code: 'FRACTION', ...terms }))
      .promotionCode!;
    expect(created).toMatchObject({ amountCents: 375, creditAmount: null, active: false });
    expect(
      await saveEuroPromotion({ operation: 'create', code: 'FRACTION', ...terms }),
    ).toMatchObject({ status: 409 });
    const legacy = (
      await client.query(
        "INSERT INTO promotion_codes (code, credit_amount, active) VALUES ('LEGACY', 5, true) RETURNING *",
      )
    ).rows[0];
    const command = {
      id: String(legacy.promotion_code_id),
      updatedAt: new Date(legacy.updated_at).toISOString(),
    };
    expect(await saveEuroPromotion({ operation: 'edit', ...command, ...terms })).toMatchObject({
      status: 409,
    });
    expect(
      (await saveEuroPromotion({ operation: 'setActive', ...command, active: false }))
        .promotionCode,
    ).toMatchObject({ active: false, creditAmount: 5, amountCents: null });
  });
});
