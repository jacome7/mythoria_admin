import { z } from 'zod';
import { google, request, type Config } from './marketing-reporting';
import type { DailyReport } from '@/db/services/marketing-external';

type Purchase = {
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
};
export function comparePurchases(purchases: Purchase[], rows: (string | null)[][]) {
  const result = {
    observed: rows.length,
    missing: 0,
    duplicates: 0,
    wrongAmount: 0,
    wrongSession: 0,
    unknownSession: 0,
    wrongCampaign: 0,
    unknownCampaign: 0,
    unknownAmount: 0,
    unexpected: 0,
  };
  const orders = new Map(purchases.map((p) => [p.transactionId, p]));
  const seen = new Set<string>();
  for (const [id, currency, value, tax, shipping, client, session, campaign] of rows) {
    if (!id) {
      result.unexpected++;
      continue;
    }
    if (seen.has(id)) result.duplicates++;
    seen.add(id);
    const order = orders.get(id);
    if (!order || (!order.eligible && !order.delivered)) {
      result.unexpected++;
      continue;
    }
    if (order.valueCents === null || order.taxCents === null || order.shippingCents === null)
      result.unknownAmount++;
    else if (
      currency !== order.currency ||
      value == null ||
      Number(value) !== order.valueCents ||
      tax == null ||
      Number(tax) !== order.taxCents ||
      Number(shipping ?? 0) !== order.shippingCents
    )
      result.wrongAmount++;
    if (
      (client && order.clientId && client !== order.clientId) ||
      (session && order.sessionId && session !== order.sessionId)
    )
      result.wrongSession++;
    else if (!client || !session || !order.clientId || !order.sessionId) result.unknownSession++;
    if (order.campaign && !campaign) result.unknownCampaign++;
    else if (order.campaign && order.campaign !== campaign) result.wrongCampaign++;
  }
  for (const p of purchases)
    if ((p.eligible || p.delivered) && !seen.has(p.transactionId)) result.missing++;
  return result;
}
export async function exportReport(
  day: string,
  purchases: Purchase[],
  config: Config,
): Promise<DailyReport> {
  const { exportDataset, stream, location } = config;
  if (!exportDataset || !stream) throw Error('Missing export configuration');
  const start = Date.parse(z.iso.date().parse(day));
  const localSuffix = (time: number) =>
    new Intl.DateTimeFormat('sv-SE', {
      timeZone: config.gaTimezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .format(time)
      .replace(/-/g, '');
  const first = localSuffix(start),
    last = localSuffix(start + 86400000 - 1);
  if (!/^\d{8}$/.test(first) || !/^\d{8}$/.test(last)) throw Error('Invalid partition');

  const number = (key: string) =>
    "(SELECT COALESCE(value.double_value,value.int_value,value.float_value) FROM UNNEST(event_params) WHERE key='" +
    key +
    "')";
  const select =
    "SELECT ecommerce.transaction_id,(SELECT value.string_value FROM UNNEST(event_params) WHERE key='currency')," +
    ['value', 'tax', 'shipping'].map((key) => 'ROUND(100*' + number(key) + ')').join(',') +
    ',user_pseudo_id,CAST(' +
    number('ga_session_id') +
    ' AS INT64),session_traffic_source_last_click.manual_campaign.campaign_name FROM `' +
    exportDataset +
    '.events_';
  // A missing daily table must fail the query, even when the adjacent day exists.
  const query =
    [...new Set([first, last])]
      .map(
        (suffix) =>
          select +
          suffix +
          '` WHERE event_timestamp >= ' +
          start * 1000 +
          ' AND event_timestamp < ' +
          (start + 86400000) * 1000 +
          " AND event_name='purchase' AND stream_id=@stream AND platform='WEB' AND (device.web_info.hostname IS NULL OR device.web_info.hostname IN ('www.mythoria.pt','mythoria.pt'))",
      )
      .join(' UNION ALL ') + ' LIMIT 10001';
  const params = {
    query,
    location,
    useLegacySql: false,
    maximumBytesBilled: '50000000',
    parameterMode: 'NAMED',
    queryParameters: [
      { name: 'stream', parameterType: { type: 'STRING' }, parameterValue: { value: stream } },
    ],
  };
  const auth = await google('bigquery');
  const url =
    'https://bigquery.googleapis.com/bigquery/v2/projects/' +
    exportDataset.split('.')[0] +
    '/queries';
  const estimate = z
    .object({ totalBytesProcessed: z.coerce.number().max(50000000) })
    .parse(await request(url, auth, { ...params, dryRun: true }));
  if (estimate.totalBytesProcessed < 0) throw Error('Invalid estimate');
  const data = z
    .object({
      jobComplete: z.literal(true),
      totalRows: z.coerce.number().max(10000),
      rows: z
        .array(z.object({ f: z.array(z.object({ v: z.string().nullable() })).length(8) }))
        .default([]),
    })
    .parse(await request(url, auth, params));
  if (data.rows.length !== data.totalRows) throw Error('Incomplete report');
  return {
    source: 'export',
    timezone: 'UTC',
    day,
    figures: comparePurchases(
      purchases,
      data.rows.map((r) => r.f.map((cell) => cell.v)),
    ),
  };
}
