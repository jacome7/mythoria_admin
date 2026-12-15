'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAdminAuth } from '@/lib/hooks/useAdminAuth';
import {
  EMPTY_WALLET_MOVEMENTS,
  type RegistrationRange,
  type WalletMovements,
} from '@/lib/analytics/registrations';
import MeasuredChartFrame from '@/components/charts/MeasuredChartFrame';

interface RevenueBucket {
  date: string;
  label: string;
  revenue: number;
  transactions: number;
  averageOrderValue: number;
  weekday?: number | null;
  isWeekend?: boolean;
  granularity: 'day' | 'month';
}

interface RevenueSnapshot {
  range: RegistrationRange;
  granularity: 'day' | 'month';
  currency: string;
  totals: {
    revenue: number;
    transactions: number;
    averageOrderValue: number;
    refundedCents: number;
  };
  buckets: RevenueBucket[];
  usageSummary: {
    totalActions: number;
    totalOrderValueCents: number;
    freeActions: number;
    surveyGifts: number;
  };
  walletMovements: WalletMovements;
}

const RANGE_OPTIONS: { label: string; value: RegistrationRange }[] = [
  { label: 'Last 7 days', value: '7d' },
  { label: 'Last 30 days', value: '30d' },
  { label: 'Last 90 days', value: '90d' },
  { label: 'Forever', value: 'forever' },
];

export default function RevenuePage() {
  const { session, loading } = useAdminAuth();
  const [snapshot, setSnapshot] = useState<RevenueSnapshot | null>(null);
  const [timePeriod, setTimePeriod] = useState<RegistrationRange>('30d');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !session?.user) {
      return;
    }

    const controller = new AbortController();
    async function fetchSnapshot() {
      try {
        setIsLoading(true);
        setError(null);
        const response = await fetch(`/api/admin/revenue/snapshot?range=${timePeriod}`, {
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Failed to load revenue data (${response.status})`);
        }
        const payload: RevenueSnapshot = await response.json();
        setSnapshot(payload);
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        console.error(err);
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        setIsLoading(false);
      }
    }

    fetchSnapshot();
    return () => controller.abort();
  }, [loading, session, timePeriod]);

  const currencyCode = (snapshot?.currency ?? 'EUR').toUpperCase();
  const currencyFormatter = useMemo(
    () =>
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currencyCode,
        minimumFractionDigits: 2,
      }),
    [currencyCode],
  );

  const totals = snapshot?.totals ?? {
    revenue: 0,
    transactions: 0,
    averageOrderValue: 0,
    refundedCents: 0,
  };
  const usageSummary = snapshot?.usageSummary ?? {
    totalActions: 0,
    totalOrderValueCents: 0,
    freeActions: 0,
    surveyGifts: 0,
  };
  const wallet = snapshot?.walletMovements ?? EMPTY_WALLET_MOVEMENTS;
  const chartData = snapshot?.buckets ?? [];
  const showEmptyState = !isLoading && totals.transactions === 0;

  if (loading || isLoading) {
    return (
      <div className="min-h-screen bg-base-200">
        <main className="container mx-auto p-6">
          <div className="flex justify-center items-center h-64">
            <span className="loading loading-spinner loading-lg"></span>
          </div>
        </main>
      </div>
    );
  }

  if (!session?.user) {
    return null;
  }

  return (
    <div className="min-h-screen bg-base-200">
      <main className="container mx-auto p-6">
        <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-3xl font-bold text-base-content mb-2">Revenue Analytics</h1>
            <p className="text-base-content/70">
              Payments and service usage.{' '}
              <a className="link link-primary" href="/revenue/payments">
                Direct payments
              </a>
            </p>
          </div>
          <div className="form-control">
            <select
              className="select select-bordered"
              value={timePeriod}
              onChange={(event) => setTimePeriod(event.target.value as RegistrationRange)}
            >
              {RANGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {snapshot && !error && (
          <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8 rounded-box bg-base-100 p-5">
            {[
              ['Refunded to payment method', currencyFormatter.format(totals.refundedCents / 100)],
              ['Wallet releases', currencyFormatter.format(wallet.walletReleaseCents / 100)],
              [
                'Refunds converted to balance',
                currencyFormatter.format(wallet.refundToBalanceCents / 100),
              ],
              ['Wallet grants', currencyFormatter.format(wallet.walletGrantCents / 100)],
              [
                'Voucher grants included above',
                currencyFormatter.format(wallet.voucherGrantCents / 100),
              ],
              ['Balance forfeitures', currencyFormatter.format(wallet.walletForfeitCents / 100)],
              ['Included service actions', usageSummary.freeActions.toLocaleString()],
              ['Survey gifts used', usageSummary.surveyGifts.toLocaleString()],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm opacity-70">{label}</dt>
                <dd className="font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
          <StatCard
            label="Gross cash captured"
            value={currencyFormatter.format(totals.revenue)}
            subtitle="EUR payments before refunds"
          />
          <StatCard
            label="Transactions"
            value={totals.transactions.toLocaleString()}
            subtitle="Captured EUR payments"
          />
          <StatCard
            label="Average payment"
            value={currencyFormatter.format(totals.averageOrderValue)}
            subtitle="Gross cash per transaction"
          />
          <StatCard
            label="Direct order value"
            value={currencyFormatter.format(usageSummary.totalOrderValueCents / 100)}
            subtitle={`${usageSummary.totalActions.toLocaleString()} actions`}
          />
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 mb-8">
          <div className="card bg-base-100 shadow-lg lg:col-span-2">
            <div className="card-body">
              <h3 className="card-title">Captured payments</h3>
              <div className="h-72 min-h-72 min-w-0">
                {error ? (
                  <div className="flex h-full items-center justify-center text-center">
                    <div>
                      <p className="font-semibold text-error">Failed to load chart</p>
                      <p className="text-sm text-base-content/70">{error}</p>
                    </div>
                  </div>
                ) : showEmptyState ? (
                  <div className="flex h-full items-center justify-center text-base-content/70">
                    No revenue recorded for this range.
                  </div>
                ) : (
                  <MeasuredChartFrame minHeight={288}>
                    {({ width, height }) => (
                      <ResponsiveContainer width={width} height={height}>
                        <ComposedChart
                          data={chartData}
                          margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.4)" />
                          <XAxis
                            dataKey="label"
                            tick={(props) => <CustomTick {...props} />}
                            interval={chartData.length > 14 ? Math.floor(chartData.length / 14) : 0}
                          />
                          <YAxis
                            yAxisId="revenue"
                            tickFormatter={(value) => currencyFormatter.format(Number(value))}
                          />
                          <YAxis
                            yAxisId="orders"
                            orientation="right"
                            allowDecimals={false}
                            tickFormatter={(value) => Number(value).toLocaleString()}
                          />
                          <Tooltip
                            content={<CustomTooltip currencyFormatter={currencyFormatter} />}
                          />
                          <Legend />
                          <Bar
                            dataKey="revenue"
                            yAxisId="revenue"
                            fill="#2563eb"
                            name="Gross cash"
                            radius={[6, 6, 0, 0]}
                          />
                          <Line
                            type="monotone"
                            dataKey="transactions"
                            yAxisId="orders"
                            stroke="#f97316"
                            strokeWidth={2}
                            dot={false}
                            name="Transactions"
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    )}
                  </MeasuredChartFrame>
                )}
              </div>
            </div>
          </div>

          <div className="card bg-base-100 shadow-lg">
            <div className="card-body">
              <h3 className="card-title">Usage snapshot</h3>
              <p className="text-sm text-base-content/70">
                Direct order value includes customer balance used on redeemed orders. Activity also
                includes historical service actions.
              </p>
              <div className="mt-6 space-y-4">
                <UsageStat
                  label="Direct order value"
                  value={currencyFormatter.format(usageSummary.totalOrderValueCents / 100)}
                />
                <UsageStat label="Total actions" value={usageSummary.totalActions} />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function StatCard({ label, value, subtitle }: { label: string; value: string; subtitle: string }) {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <p className="text-xs uppercase tracking-wide text-base-content/60">{label}</p>
        <p className="text-3xl font-bold mt-2">{value}</p>
        <p className="text-sm text-base-content/60">{subtitle}</p>
      </div>
    </div>
  );
}

function UsageStat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm text-base-content/70">{label}</span>
      <span className="text-lg font-semibold">{value.toLocaleString()}</span>
    </div>
  );
}

function CustomTick({
  x = 0,
  y = 0,
  payload,
}: {
  x?: number | string;
  y?: number | string;
  payload?: { value: string };
}) {
  const resolvedY = typeof y === 'number' ? y : Number(y ?? 0);
  const resolvedX = typeof x === 'number' || typeof x === 'string' ? x : 0;
  return (
    <text x={resolvedX} y={resolvedY + 10} fill="#64748b" textAnchor="middle" fontSize={12}>
      {payload?.value ?? ''}
    </text>
  );
}

function CustomTooltip({
  active,
  payload,
  currencyFormatter,
}: {
  active?: boolean;
  payload?: { payload: RevenueBucket }[];
  currencyFormatter: Intl.NumberFormat;
}) {
  if (!active || !payload?.length) return null;
  const datum = payload[0].payload;
  return (
    <div className="rounded-lg border border-base-200 bg-base-100 px-3 py-2 text-sm shadow">
      <p className="font-semibold">
        {datum.granularity === 'day' ? formatFullDate(datum.date) : formatFullMonth(datum.date)}
      </p>
      <p>Gross cash {currencyFormatter.format(datum.revenue)}</p>
      <p>Transactions {datum.transactions.toLocaleString()}</p>
      <p>Average payment {currencyFormatter.format(datum.averageOrderValue)}</p>
    </div>
  );
}

function formatFullDate(value: string) {
  const date = new Date(value);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    timeZone: 'UTC',
  });
}

function formatFullMonth(value: string) {
  const date = new Date(value);
  return date.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
