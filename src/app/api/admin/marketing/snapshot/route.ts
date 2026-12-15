import { authenticateAdmin } from '@/lib/api-helpers';
import { resolveMarketingWindow } from '@/lib/analytics/marketing';
import {
  getMarketingBusiness,
  getMarketingContribution,
  getMarketingTraffic,
} from '@/db/services/marketing';
import { getMarketingExternalSnapshot } from '@/db/services/marketing-external';
import { getMarketingLocalReconciliation } from '@/db/services/marketing-reconciliation';
import { reportingConfig } from '@/lib/analytics/marketing-reporting';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const privateHeaders = { 'Cache-Control': 'private, no-store' };

function activationDates() {
  try {
    const config = reportingConfig.parse(
      JSON.parse(process.env.MARKETING_REPORTING_CONFIG ?? '{}'),
    );
    return {
      ga4ActiveFrom: config.ga4ActiveFrom ? new Date(config.ga4ActiveFrom) : undefined,
      adsActiveFrom: config.adsActiveFrom ? new Date(config.adsActiveFrom) : undefined,
    };
  } catch {
    console.error('Marketing reporting configuration is invalid');
    return {};
  }
}

export async function GET(request: Request) {
  const admin = await authenticateAdmin();
  if ('error' in admin) return admin.error;

  let window: ReturnType<typeof resolveMarketingWindow>;
  try {
    window = resolveMarketingWindow(new URL(request.url).searchParams);
  } catch (error) {
    return Response.json(
      { error: (error as Error).message },
      { status: 400, headers: privateHeaders },
    );
  }

  const [business, traffic, external, reconciliation] = await Promise.all([
    getMarketingBusiness(window).catch(() => {
      console.error('Marketing business totals unavailable');
      return null;
    }),
    getMarketingTraffic(window),
    getMarketingExternalSnapshot(window).catch(() => {
      console.error('Marketing external reports unavailable');
      return null;
    }),
    getMarketingLocalReconciliation({
      ...window,
      ...activationDates(),
      includePurchases: false,
    }),
  ]);
  const contribution = business
    ? await getMarketingContribution(
        window,
        business.cash.find((row) => row.currency === 'EUR')?.cashOrders ?? 0,
      )
    : null;

  return Response.json(
    {
      window,
      timezone: 'UTC',
      business,
      traffic,
      external,
      coverage: reconciliation?.coverage ?? null,
      contribution,
    },
    { headers: privateHeaders },
  );
}
