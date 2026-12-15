import { aggregateReports, dailyImports } from '@/db/services/marketing-external';
import { comparePurchases } from '@/lib/analytics/marketing-export';
import { reportingConfig, sources } from '@/lib/analytics/marketing-reporting';
jest.mock('@/db', () => ({}));
const day = '2026-01-03';
const row = {
  day,
  timezone: 'UTC',
  source: 'googleAds',
  origin: 'api',
  currency: 'EUR',
  figures: { spend: 4, clicks: 2 },
  refreshedAt: new Date(),
};
const range = { startDate: day, endDateExclusive: '2026-01-04', asOf: new Date() };
test('imports cannot inject identifiers, duplicate a source date, or fabricate export checks', () => {
  const input = { day, timezone: 'UTC', source: 'search', figures: { clicks: 0 } };
  expect(dailyImports.parse([input])).toEqual([input]);
  for (const rows of [
    [input, input],
    [{ ...input, author: 'x' }],
    [{ ...input, figures: { clicks: -1 } }],
    [{ ...input, source: 'export', figures: { missing: 0 } }],
  ])
    expect(dailyImports.safeParse(rows).success).toBe(false);
});
test('API wins per day without adding imported spend or estimating missing days', () => {
  const rows = [row, { ...row, origin: 'import', figures: { clicks: 5, spend: 88 } }];
  const snapshot = aggregateReports(rows, range);
  expect(
    snapshot.acquisition.find((m) => m.label === 'Spend' && m.source === 'Google Ads')?.value,
  ).toBe(4);
  expect(
    aggregateReports(rows, { ...range, endDateExclusive: '2026-01-05' }).acquisition.every(
      (m) => m.value === null,
    ),
  ).toBe(true);
});
test('matches private transactions without returning any identifiers', () => {
  const order = {
    transactionId: 'unique-private',
    currency: 'EUR',
    valueCents: 472,
    taxCents: 28,
    shippingCents: 0,
    clientId: '1.2',
    sessionId: '3',
    campaign: 'kids_adventures',
    eligible: true,
    delivered: true,
  };
  const values = [order.transactionId, 'EUR', '472', '28', null, '1.2', '3', 'kids_adventures'];
  expect(comparePurchases([order], []).missing).toBe(1);
  expect(comparePurchases([{ ...order, clientId: null, sessionId: null }], [values])).toMatchObject(
    {
      unknownSession: 1,
      wrongSession: 0,
    },
  );
  const missingSession = values.map((value, index) => (index === 6 ? null : value));
  expect(comparePurchases([order], [missingSession])).toMatchObject({
    unknownSession: 1,
    wrongSession: 0,
  });
  expect(comparePurchases([{ ...order, clientId: '4.5' }], [missingSession])).toMatchObject({
    unknownSession: 0,
    wrongSession: 1,
  });
  const result = comparePurchases(
    [order],
    [values, [order.transactionId, 'EUR', '500', '28', null, '1.2', '4', 'different']],
  );
  expect(result).toMatchObject({
    duplicates: 1,
    wrongAmount: 1,
    wrongSession: 1,
    wrongCampaign: 1,
    unknownSession: 0,
    missing: 0,
  });
  expect(JSON.stringify(result)).not.toContain('unique-private');
});
test('restricts reporting configuration and never queries a missing source', () => {
  expect(reportingConfig.safeParse({ exportDataset: 'invalid; query' }).success).toBe(false);
  expect(sources(day, reportingConfig.parse({}))).not.toHaveProperty('ga4');
});
