import { MAX_STATISTICS_DAY_SPAN } from './statisticsWindow';

const DAY_MS = 86_400_000;

export const MARKETING_RANGES = ['today', 'yesterday', '7d', '30d', 'custom'] as const;
export type MarketingRange = (typeof MARKETING_RANGES)[number];

export interface MarketingWindow {
  startDate: string;
  endDateExclusive: string;
  asOf: Date;
}

export function resolveMarketingWindow(
  params: URLSearchParams,
  now = new Date(),
): MarketingWindow & { range: MarketingRange; partialDay: boolean } {
  const range = params.get('range') ?? '7d';
  const today = Date.parse(now.toISOString().slice(0, 10));
  const from = params.get('from');
  const to = params.get('to');
  if (
    !MARKETING_RANGES.some((value) => value === range) ||
    (range !== 'custom' && (from !== null || to !== null))
  ) {
    throw new RangeError('Select a supported reporting range.');
  }
  const start =
    range === 'custom'
      ? parseDay(from)
      : today -
        DAY_MS * (range === 'yesterday' ? 1 : range === '30d' ? 29 : range === '7d' ? 6 : 0);
  const last = range === 'custom' ? parseDay(to) : today - (range === 'yesterday' ? DAY_MS : 0);
  if (start > last || last > today || (last - start) / DAY_MS + 1 > MAX_STATISTICS_DAY_SPAN) {
    throw new RangeError(`Select up to ${MAX_STATISTICS_DAY_SPAN} days ending today or earlier.`);
  }
  return {
    range: range as MarketingRange,
    startDate: toDay(start),
    endDateExclusive: toDay(last + DAY_MS),
    asOf: now,
    partialDay: last === today,
  };
}

function toDay(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseDay(value: string | null) {
  const time = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) : NaN;
  if (!Number.isFinite(time) || toDay(time) !== value) {
    throw new RangeError('Enter valid start and end dates.');
  }
  return time;
}

export interface MarketingMetric {
  label: string;
  value: number | null;
}

export interface CohortMetrics {
  registrations: number;
  creators: number;
  completers: number;
  completedStories: number;
  checkoutAuthors: number;
  checkouts: number;
  firstPayers: number;
}

export interface MarketingCashRow {
  currency: string;
  cashOrders: number;
  firstPayers: number;
  repeatOrders: number;
  unclassifiedOrders: number;
  grossCents: number;
  refundCount: number;
  paidRefundsCents: number | null;
  cohortGrossCents: number;
}

export interface MarketingContribution {
  matchedOrders: number;
  cashOrders: number;
  contributionCents: number | null;
}

export function summarizeContribution(
  orders: Array<{
    gross: number;
    tax: number | null;
    fee: number | null;
    refundExTax: number | null;
    productCost: number | null;
  }>,
  cashOrders: number,
): MarketingContribution {
  let matchedOrders = 0;
  let contributionCents = 0;
  for (const { gross, tax, fee, refundExTax, productCost } of orders) {
    if (tax === null || fee === null || refundExTax === null || productCost === null) continue;
    matchedOrders++;
    contributionCents += gross - tax - fee - refundExTax - productCost;
  }
  return { matchedOrders, cashOrders, contributionCents: matchedOrders ? contributionCents : null };
}
