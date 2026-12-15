/** @jest-environment node */
import { isGa4ReportingDay, reportingConfig, sources } from '@/lib/analytics/marketing-reporting';

jest.mock('google-auth-library', () => ({
  GoogleAuth: jest.fn().mockImplementation(() => ({
    getAccessToken: jest.fn().mockResolvedValue('test-token'),
  })),
}));

const config = reportingConfig.parse({
  gaProperty: '123',
  ga4ActiveFrom: '2026-12-13T22:05:18Z',
});
const asOf = new Date('2026-12-15T01:00:00Z');
const emptyReport = {
  dimensionHeaders: [{ name: 'eventName' }],
  metricHeaders: [{ name: 'eventCount' }],
  metadata: { timeZone: 'America/New_York' },
};

afterEach(() => jest.restoreAllMocks());

test('GA4 reporting starts on the UTC activation date', () => {
  expect(isGa4ReportingDay('2026-12-12', config)).toBe(false);
  expect(sources('2026-12-12', config, asOf)).not.toHaveProperty('ga4');
  expect(isGa4ReportingDay('2026-12-13', config)).toBe(true);
  expect(sources('2026-12-13', config, asOf)).toHaveProperty('ga4');
  expect(sources('2026-12-12', { ...config, ga4ActiveFrom: undefined }, asOf)).toHaveProperty(
    'ga4',
  );
});

test('an empty report is pending only for the current property date', async () => {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(emptyReport));
  await expect(sources('2026-12-14', config, asOf).ga4()).resolves.toBeNull();
  await expect(sources('2026-12-13', config, asOf).ga4()).rejects.toThrow('Empty GA4 report');
});

test('HTTP errors, thresholding and incomplete results are still failures today', async () => {
  jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ error: 'Forbidden' }, { status: 403 }))
    .mockResolvedValueOnce(
      Response.json({ ...emptyReport, metadata: { subjectToThresholding: true } }),
    )
    .mockResolvedValueOnce(Response.json({ ...emptyReport, rowCount: 1 }));
  const { ga4 } = sources('2026-12-15', config, asOf);
  await expect(ga4()).rejects.toThrow('Reporting request failed 403');
  await expect(ga4()).rejects.toThrow('Thresholded');
  await expect(ga4()).rejects.toThrow('Incomplete GA4 report');
});

test('a report with observed GA4 events is available', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Response.json({
      ...emptyReport,
      rowCount: 1,
      rows: [{ dimensionValues: [{ value: 'purchase' }], metricValues: [{ value: '2' }] }],
    }),
  );
  await expect(sources('2026-12-14', config, asOf).ga4()).resolves.toMatchObject({
    figures: { purchases: 2, refunds: 0 },
  });
});
