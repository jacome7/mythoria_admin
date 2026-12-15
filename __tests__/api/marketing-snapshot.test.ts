import { NextResponse } from 'next/server';
import { GET } from '@/app/api/admin/marketing/snapshot/route';
import { authenticateAdmin } from '@/lib/api-helpers';
import {
  getMarketingBusiness,
  getMarketingContribution,
  getMarketingTraffic,
} from '@/db/services/marketing';
import { getMarketingExternalSnapshot } from '@/db/services/marketing-external';
import { getMarketingLocalReconciliation } from '@/db/services/marketing-reconciliation';

jest.mock('@/lib/api-helpers');
jest.mock('@/db/services/marketing');
jest.mock('@/db/services/marketing-external');
jest.mock('@/db/services/marketing-reconciliation');

const auth = jest.mocked(authenticateAdmin);
const business = jest.mocked(getMarketingBusiness);

beforeEach(() => {
  jest.resetAllMocks();
  auth.mockResolvedValue({ email: 'admin@example.test' });
});

it('rejects unauthorized and invalid requests before reading the reports', async () => {
  auth.mockResolvedValueOnce({ error: NextResponse.json({}, { status: 401 }) });
  expect((await GET(new Request('https://example.test/api/admin/marketing/snapshot'))).status).toBe(
    401,
  );
  expect(
    (await GET(new Request('https://example.test/api/admin/marketing/snapshot?range=custom')))
      .status,
  ).toBe(400);
  expect(business).not.toHaveBeenCalled();
});

it('returns only aggregate reconciliation and allows independent sources to be unavailable', async () => {
  const alert = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  business.mockRejectedValue(new Error('Business DB unavailable'));
  jest.mocked(getMarketingTraffic).mockResolvedValue(null);
  jest
    .mocked(getMarketingExternalSnapshot)
    .mockResolvedValue({ acquisition: [], attribution: [], reconciliation: [] });
  jest.mocked(getMarketingLocalReconciliation).mockResolvedValue({
    coverage: [],
    purchases: [
      {
        transactionId: 'private-test-transaction',
        currency: 'EUR',
        valueCents: 900,
        taxCents: 100,
        shippingCents: 0,
        clientId: '123.456',
        sessionId: '1234',
        campaign: 'fixture',
        eligible: true,
        delivered: true,
        occurredAt: '2026-01-01T10:00:00Z',
      },
    ],
  });

  try {
    const response = await GET(new Request('https://example.test/api/admin/marketing/snapshot'));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await response.text();
    expect(JSON.parse(body)).toMatchObject({ business: null, traffic: null, coverage: [] });
    expect(body).not.toContain('private-test-transaction');
    expect(body).not.toContain('123.456');
    expect(getMarketingContribution).not.toHaveBeenCalled();
  } finally {
    alert.mockRestore();
  }
});
