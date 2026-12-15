import { and, gte, lt, lte } from 'drizzle-orm';
import { z } from 'zod';
import { getBackofficeDb } from '@/db';
import { marketingDaily } from '@/db/schema/marketing-daily';

export type MarketingExternalMetric = {
  source: string;
  label: string;
  value: number | null;
  unit: 'count' | 'currency' | 'percent';
  currency?: string;
  coverageThrough?: string;
  refreshedAt?: string;
  note?: string;
};
export type MarketingExternalSnapshot = Record<
  'acquisition' | 'attribution' | 'reconciliation',
  MarketingExternalMetric[]
>;
const fields = {
  search: ['clicks'],
  googleAds: ['clicks', 'spend', 'conversions'],
  chatgptAds: ['clicks', 'spend', 'conversions'],
  ga4: ['registrations', 'checkouts', 'purchases', 'refunds'],
  export: [
    'observed',
    'missing',
    'duplicates',
    'wrongAmount',
    'wrongSession',
    'unknownSession',
    'wrongCampaign',
    'unknownCampaign',
    'unknownAmount',
    'unexpected',
  ],
  health: ['missing', 'failed', 'duplicates', 'overdue', 'missingSession', 'suppressionAlerts'],
} as const;
const names = {
  search: 'Search Console',
  googleAds: 'Google Ads',
  chatgptAds: 'ChatGPT Ads',
  ga4: 'GA4',
  export: 'BigQuery',
  health: 'Delivery',
};
export const dailyReport = z
  .object({
    day: z.iso.date(),
    source: z.enum(['search', 'googleAds', 'chatgptAds', 'ga4', 'export', 'health']),
    timezone: z
      .string()
      .max(64)
      .refine((v) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    figures: z.record(z.string(), z.number().finite().nonnegative()),
  })
  .strict()
  .refine(
    (r) =>
      r.day <= new Date().toISOString().slice(0, 10) &&
      Object.keys(r.figures).length > 0 &&
      Object.entries(r.figures).every(
        ([k, v]) =>
          (fields[r.source] as readonly string[]).includes(k) &&
          (k === 'spend' ? !!r.currency : k === 'conversions' || Number.isSafeInteger(v)),
      ),
  );
export type DailyReport = z.infer<typeof dailyReport>;
export const dailyImports = z
  .array(dailyReport)
  .min(1)
  .max(2000)
  .refine(
    (rows) =>
      rows.every((r) => !['health', 'export'].includes(r.source)) &&
      new Set(rows.map((r) => r.day + r.source)).size === rows.length,
  );
export async function saveReports(rows: DailyReport[], origin: 'api' | 'import') {
  const checked = (origin === 'import' ? dailyImports : z.array(dailyReport)).parse(rows);
  await getBackofficeDb().transaction(async (tx) => {
    for (const row of checked) {
      const data = { ...row, origin, currency: row.currency ?? null, refreshedAt: new Date() };
      await tx
        .insert(marketingDaily)
        .values(data)
        .onConflictDoUpdate({
          target: [marketingDaily.day, marketingDaily.source, marketingDaily.origin],
          set: data,
        });
    }
  });
}
type Window = { startDate: string; endDateExclusive: string; asOf: Date };
export function aggregateReports(rows: (typeof marketingDaily.$inferSelect)[], window: Window) {
  const result: MarketingExternalSnapshot = {
    acquisition: [],
    attribution: [],
    reconciliation: [],
  };
  const days = (Date.parse(window.endDateExclusive) - Date.parse(window.startDate)) / 86400000;
  for (const source of Object.keys(fields) as (keyof typeof fields)[]) {
    for (const key of fields[source]) {
      const selected = new Map<string, (typeof rows)[number]>();
      for (const row of rows) {
        if (row.source !== source || row.figures[key] === undefined) continue;
        if (!selected.has(row.day) || row.origin === 'api') selected.set(row.day, row);
      }
      const series = Array.from(selected.values());
      const spend = key === 'spend';
      const compatible =
        new Set(series.map((r) => r.timezone)).size === 1 &&
        (!spend || new Set(series.map((r) => r.currency)).size === 1);
      const group =
        source === 'export' || source === 'health'
          ? 'reconciliation'
          : key === 'clicks' || spend
            ? 'acquisition'
            : 'attribution';
      result[group].push({
        source: names[source],
        label: key
          .replace(/[A-Z]/g, (c) => ' ' + c.toLowerCase())
          .replace(/^./, (c) => c.toUpperCase()),
        value:
          compatible && series.length === days
            ? series.reduce((n, r) => n + r.figures[key], 0)
            : null,
        unit: spend ? 'currency' : 'count',
        currency: spend ? (series[0]?.currency ?? undefined) : undefined,
        coverageThrough: [...selected.keys()].sort().pop(),
        refreshedAt: series.length
          ? new Date(Math.max(...series.map((r) => r.refreshedAt.getTime()))).toISOString()
          : undefined,
        note: compatible
          ? series.length +
            ' / ' +
            days +
            ' days · ' +
            series[0].timezone +
            (series.some((r) => r.origin === 'import') ? ' · includes imports' : '')
          : 'Missing or incompatible coverage',
      });
    }
  }
  return result;
}
export async function getMarketingExternalSnapshot(
  window: Window,
): Promise<MarketingExternalSnapshot> {
  try {
    const rows = await getBackofficeDb()
      .select()
      .from(marketingDaily)
      .where(
        and(
          gte(marketingDaily.day, window.startDate),
          lt(marketingDaily.day, window.endDateExclusive),
          lte(marketingDaily.refreshedAt, window.asOf),
        ),
      );
    return aggregateReports(rows, window);
  } catch {
    return aggregateReports([], window);
  }
}
