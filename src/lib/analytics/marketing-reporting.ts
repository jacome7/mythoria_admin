import { GoogleAuth } from 'google-auth-library';
import { z } from 'zod';
import type { DailyReport } from '@/db/services/marketing-external';
const numeric = z.union([z.number(), z.string().regex(/^\d+(?:\.\d+)?$/)]).transform(Number);
export const reportingConfig = z
  .object({
    searchSite: z.string().optional(),
    gaProperty: z.string().regex(/^\d+$/).optional(),
    gaTimezone: z.string().default('Europe/Lisbon'),
    googleCustomer: z.string().regex(/^\d+$/).optional(),
    googleVersion: z
      .string()
      .regex(/^v\d+$/)
      .optional(),
    googleManager: z.string().regex(/^\d+$/).optional(),
    chatTimezone: z.string().default('Europe/Lisbon'),
    exportDataset: z
      .string()
      .regex(/^[a-z][a-z0-9-]+\.analytics_\d+$/)
      .optional(),
    stream: z.string().regex(/^\d+$/).optional(),
    location: z.string().default('EU'),
    ga4ActiveFrom: z.iso.datetime().optional(),
    adsActiveFrom: z.iso.datetime().optional(),
  })
  .strict();
export type Config = z.infer<typeof reportingConfig>;
export function isGa4ReportingDay(day: string, c: Config) {
  return !c.ga4ActiveFrom || day >= c.ga4ActiveFrom.slice(0, 10);
}

export async function request(url: string, headers: Record<string, string>, body?: unknown) {
  const response = await fetch(url, {
    headers: { ...headers, 'Content-Type': 'application/json' },
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(25000),
    redirect: 'error',
  });
  if (!response.ok) throw Error('Reporting request failed ' + response.status);
  return response.json() as Promise<unknown>;
}
export async function google(scope: string) {
  const token = await new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/' + scope],
  }).getAccessToken();
  if (!token) throw Error('No reporting credentials');
  return { Authorization: 'Bearer ' + token };
}
export function sources(
  day: string,
  c: Config,
  asOf = new Date(),
): Record<string, () => Promise<DailyReport | null>> {
  const tasks: Record<string, () => Promise<DailyReport | null>> = {};
  if (c.searchSite)
    tasks.search = async () => {
      const data = z
        .object({ rows: z.array(z.object({ clicks: numeric })).length(1) })
        .parse(
          await request(
            'https://www.googleapis.com/webmasters/v3/sites/' +
              encodeURIComponent(c.searchSite!) +
              '/searchAnalytics/query',
            await google('webmasters.readonly'),
            { startDate: day, endDate: day, dataState: 'final' },
          ),
        );
      return {
        source: 'search',
        day,
        timezone: 'America/Los_Angeles',
        figures: { clicks: data.rows[0].clicks },
      };
    };
  if (c.gaProperty && isGa4ReportingDay(day, c))
    tasks.ga4 = async () => {
      const data = z
        .object({
          dimensionHeaders: z.tuple([z.object({ name: z.literal('eventName') })]),
          metricHeaders: z.tuple([z.object({ name: z.literal('eventCount') })]),
          rowCount: z.number().int().nonnegative().optional(),
          rows: z
            .array(
              z.object({
                dimensionValues: z.tuple([z.object({ value: z.string() })]),
                metricValues: z.tuple([z.object({ value: numeric })]),
              }),
            )
            .default([]),
          metadata: z
            .object({
              subjectToThresholding: z.boolean().optional(),
              timeZone: z.string().optional(),
            })
            .optional(),
        })
        .parse(
          await request(
            'https://analyticsdata.googleapis.com/v1beta/properties/' + c.gaProperty + ':runReport',
            await google('analytics.readonly'),
            {
              dateRanges: [{ startDate: day, endDate: day }],
              dimensions: [{ name: 'eventName' }],
              metrics: [{ name: 'eventCount' }],
            },
          ),
        );
      if (data.metadata?.subjectToThresholding) throw Error('Thresholded');
      if (data.rowCount !== undefined && data.rowCount !== data.rows.length)
        throw Error('Incomplete GA4 report');
      const timezone = data.metadata?.timeZone ?? c.gaTimezone;
      if (data.rows.length === 0) {
        const today = new Intl.DateTimeFormat('sv-SE', {
          timeZone: timezone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(asOf);
        if (day === today) return null;
        throw Error('Empty GA4 report');
      }
      const count = (name: string) =>
        data.rows.find((r) => r.dimensionValues[0].value === name)?.metricValues[0].value ?? 0;
      return {
        source: 'ga4',
        day,
        timezone,
        figures: {
          registrations: count('sign_up'),
          checkouts: count('begin_checkout'),
          purchases: count('purchase'),
          refunds: count('refund'),
        },
      };
    };
  const developer = process.env.MARKETING_GOOGLE_ADS_TOKEN;
  if (developer && c.googleCustomer && c.googleVersion)
    tasks.googleAds = async () => {
      const data = z
        .object({
          results: z
            .array(
              z.object({
                customer: z.object({ timeZone: z.string(), currencyCode: z.string() }),
                metrics: z.object({ clicks: numeric, costMicros: numeric, conversions: numeric }),
              }),
            )
            .length(1),
        })
        .parse(
          await request(
            'https://googleads.googleapis.com/' +
              c.googleVersion +
              '/customers/' +
              c.googleCustomer +
              '/googleAds:search',
            {
              ...(await google('adwords')),
              'developer-token': developer,
              ...(c.googleManager ? { 'login-customer-id': c.googleManager } : {}),
            },
            {
              query:
                "SELECT customer.time_zone, customer.currency_code, metrics.clicks, metrics.cost_micros, metrics.conversions FROM customer WHERE segments.date = '" +
                day +
                "'",
            },
          ),
        );
      const { metrics, customer } = data.results[0];
      return {
        source: 'googleAds',
        day,
        timezone: customer.timeZone,
        currency: customer.currencyCode,
        figures: {
          clicks: metrics.clicks,
          spend: metrics.costMicros / 1000000,
          conversions: metrics.conversions,
        },
      };
    };
  const key = process.env.MARKETING_CHATGPT_ADS_KEY;
  if (key)
    tasks.chatgptAds = async () => {
      const query = new URLSearchParams({
        aggregation_level: 'campaign',
        time_granularity: 'none',
        'time_ranges[]': JSON.stringify({
          type: 'date_range',
          since: day,
          until: day,
          timezone: c.chatTimezone,
        }),
      });
      for (const field of ['clicks', 'spend', 'conversions']) query.append('fields[]', field);
      const data = z
        .object({
          account_currency: z.string(),
          has_more: z.literal(false).optional(),
          data: z.array(z.object({ clicks: numeric, spend: numeric, conversions: numeric })).min(1),
        })
        .parse(
          await request('https://api.ads.openai.com/v1/ad_account/insights?' + query, {
            Authorization: 'Bearer ' + key,
          }),
        );
      return {
        source: 'chatgptAds',
        day,
        timezone: c.chatTimezone,
        currency: data.account_currency,
        figures: data.data.reduce(
          (a, b) => ({
            clicks: a.clicks + b.clicks,
            spend: a.spend + b.spend,
            conversions: a.conversions + b.conversions,
          }),
          { clicks: 0, spend: 0, conversions: 0 },
        ),
      };
    };
  return tasks;
}
