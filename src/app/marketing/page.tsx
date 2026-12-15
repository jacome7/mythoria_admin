'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useAdminAuth } from '@/lib/hooks/useAdminAuth';
import type {
  CohortMetrics,
  MarketingCashRow,
  MarketingContribution,
  MarketingMetric,
  MarketingRange,
} from '@/lib/analytics/marketing';
import type { MarketingCoverageRow } from '@/db/services/marketing-reconciliation';
import type { MarketingExternalSnapshot } from '@/db/services/marketing-external';

const ranges: Array<{ value: Exclude<MarketingRange, 'custom'>; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
];

const countFormatter = new Intl.NumberFormat('en');
const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
  hourCycle: 'h23',
});

interface Snapshot {
  window: { asOf: string; startDate: string; endDateExclusive: string; partialDay: boolean };
  timezone: 'UTC';
  business: {
    latest: CohortMetrics;
    mature: CohortMetrics;
    cash: MarketingCashRow[];
    activity: MarketingMetric[];
  } | null;
  traffic: {
    surfaces: Array<{ surface: string; requests: number; firstDate: string; lastDate: string }>;
    coverageDays: number | null;
  } | null;
  external: MarketingExternalSnapshot | null;
  coverage: MarketingCoverageRow[] | null;
  contribution: MarketingContribution | null;
}

function count(value: number | null) {
  return value === null ? 'Unavailable' : countFormatter.format(value);
}

function money(cents: number | null, currency: string) {
  return cents === null
    ? 'Unavailable'
    : new Intl.NumberFormat('en', { style: 'currency', currency }).format(cents / 100);
}

function trafficSurface(surface: string) {
  const labels: Record<string, string> = {
    home: 'Homepage',
    landing: 'General landing pages',
    reader: 'Reader',
    creation: 'Story creation',
    auth: 'Authentication',
    pricing: 'Pricing',
    checkout: 'Checkout',
    commerce: 'Commerce (historical)',
    other: 'Other (historical)',
    lp_children: 'Children’s books',
    lp_grandparents: 'Grandparents',
    lp_romance: 'Romance',
    lp_autism: 'Autism support',
    lp_workshops: 'Workshops',
    lp_supportive: 'Supportive stories',
    lp_travel: 'Family travel',
    lp_christmas: 'Christmas',
  };
  const campaign = surface.startsWith('campaign_');
  const label = surface.replace(/^campaign_/, '').replace(/[_-]/g, ' ');
  return labels[surface] ?? (campaign ? `Campaign · ${label}` : label);
}

function ExternalMetrics({ rows }: { rows: MarketingExternalSnapshot['acquisition'] | undefined }) {
  if (!rows?.length) return <p className="text-sm">Unavailable</p>;
  return (
    <div className="overflow-x-auto">
      <table className="table table-sm">
        <thead>
          <tr>
            <th>Source</th>
            <th>Metric</th>
            <th className="text-right">Value</th>
            <th>Coverage</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((metric, index) => (
            <tr key={`${metric.source}-${metric.label}-${index}`}>
              <td>{metric.source}</td>
              <td>{metric.label}</td>
              <td className="text-right tabular-nums">
                {metric.value === null
                  ? 'Unavailable'
                  : metric.unit === 'currency' && metric.currency
                    ? money(metric.value * 100, metric.currency)
                    : metric.unit === 'percent'
                      ? `${count(metric.value)}%`
                      : count(metric.value)}
              </td>
              <td className="text-xs">
                {metric.coverageThrough && <div>Through {metric.coverageThrough}</div>}
                {metric.refreshedAt && (
                  <div>Refreshed {dateFormatter.format(new Date(metric.refreshedAt))} UTC</div>
                )}
                {metric.note && <div>{metric.note}</div>}
                {!metric.coverageThrough && !metric.refreshedAt && !metric.note && 'Unavailable'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const funnelRows: Array<{ key: keyof CohortMetrics; label: string }> = [
  { key: 'registrations', label: 'Registrations' },
  { key: 'creators', label: 'Unique creators' },
  { key: 'completers', label: 'Authors with completed stories' },
  { key: 'completedStories', label: 'Completed stories' },
  { key: 'checkoutAuthors', label: 'Authors who started checkout' },
  { key: 'checkouts', label: 'Checkouts' },
  { key: 'firstPayers', label: 'First payers' },
];

export default function MarketingPage() {
  const { session, loading } = useAdminAuth();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [query, setQuery] = useState('range=7d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !session?.user) return;
    const controller = new AbortController();
    async function read() {
      try {
        setFetching(true);
        setError(null);
        const response = await fetch(`/api/admin/marketing/snapshot?${query}`, {
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? 'Could not load marketing analytics.');
        setSnapshot(data as Snapshot);
      } catch (err) {
        if (!controller.signal.aborted) {
          setSnapshot(null);
          setError(err instanceof Error ? err.message : 'Could not load marketing analytics.');
        }
      } finally {
        if (!controller.signal.aborted) setFetching(false);
      }
    }
    void read();
    return () => controller.abort();
  }, [loading, session?.user, query, refresh]);

  function setCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQuery(new URLSearchParams({ range: 'custom', from, to }).toString());
  }

  if (loading) return <div className="p-8">Loading…</div>;
  if (!session?.user) return null;

  return (
    <main className="container mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      <header className="space-y-3">
        <h1 className="text-3xl font-bold">Marketing analytics</h1>
        <div className="flex flex-wrap items-end gap-3">
          <div className="join" aria-label="Reporting period">
            {ranges.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                className={`btn btn-sm join-item ${query === `range=${value}` ? 'btn-primary' : ''}`}
                aria-pressed={query === `range=${value}`}
                onClick={() => setQuery(`range=${value}`)}
              >
                {label}
              </button>
            ))}
          </div>
          <form onSubmit={setCustom} className="flex flex-wrap items-end gap-2">
            <label className="form-control text-sm">
              From
              <input
                className="input input-bordered input-sm"
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                required
              />
            </label>
            <label className="form-control text-sm">
              Through
              <input
                className="input input-bordered input-sm"
                type="date"
                min={from || undefined}
                value={to}
                onChange={(event) => setTo(event.target.value)}
                required
              />
            </label>
            <button type="submit" className="btn btn-sm">
              Apply dates
            </button>
          </form>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setRefresh(refresh + 1)}
          >
            Refresh
          </button>
        </div>
        {fetching && <p role="status">Loading marketing analytics…</p>}
        {error && (
          <p role="alert" className="text-error">
            {error}
          </p>
        )}
        {snapshot && !fetching && (
          <p className="text-sm text-base-content/70">
            {snapshot.window.startDate} through{' '}
            {new Date(Date.parse(snapshot.window.endDateExclusive) - 86_400_000)
              .toISOString()
              .slice(0, 10)}{' '}
            UTC
            {snapshot.window.partialDay && ' · Current day partial'}
            {' · Last refreshed '}
            {dateFormatter.format(new Date(snapshot.window.asOf))} UTC
          </p>
        )}
      </header>
      {snapshot && !fetching && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="card bg-base-100 shadow-sm border border-base-300">
            <div className="card-body">
              <h2 className="card-title">Acquisition</h2>
              <div>
                <h3 className="font-semibold">Document requests</h3>
                <p className="text-sm text-base-content/70">
                  Repeat visits count again. In-app navigation can skip document requests.
                </p>
                {snapshot.traffic && snapshot.traffic.coverageDays !== null && (
                  <p className="text-sm text-base-content/70">
                    Collection confirmed on {count(snapshot.traffic.coverageDays)} UTC days.
                  </p>
                )}
                {snapshot.traffic?.surfaces.length ? (
                  <dl className="divide-y divide-base-300">
                    {snapshot.traffic.surfaces.map((row) => (
                      <div key={row.surface} className="flex justify-between gap-6 py-2">
                        <dt>{trafficSurface(row.surface)}</dt>
                        <dd className="tabular-nums">{count(row.requests)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-sm">
                    {snapshot.traffic?.coverageDays
                      ? 'No request rows in this period'
                      : 'Unavailable'}
                  </p>
                )}
              </div>
              <ExternalMetrics rows={snapshot.external?.acquisition} />
            </div>
          </section>
          <section className="card bg-base-100 shadow-sm border border-base-300">
            <div className="card-body">
              <h2 className="card-title">Customer funnel</h2>
              <p className="text-sm text-base-content/70">
                In-period registrations, followed through refresh time. Mature D7 includes only
                accounts with a full seven days of follow-up and counts activity from those seven
                days.
              </p>
              <div className="overflow-x-auto">
                <table className="table table-sm">
                  <thead>
                    <tr>
                      <th>Outcome</th>
                      <th className="text-right">Latest</th>
                      <th className="text-right">Mature D7</th>
                    </tr>
                  </thead>
                  <tbody>
                    {funnelRows.map(({ key, label }) => (
                      <tr key={key}>
                        <th>{label}</th>
                        <td className="text-right tabular-nums">
                          {count(snapshot.business?.latest[key] ?? null)}
                        </td>
                        <td className="text-right tabular-nums">
                          {count(snapshot.business?.mature[key] ?? null)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details className="collapse collapse-arrow bg-base-200">
                <summary className="collapse-title font-semibold">
                  Activity during the selected period
                </summary>
                <dl className="collapse-content divide-y divide-base-300">
                  {snapshot.business?.activity.map((metric) => (
                    <div key={metric.label} className="flex justify-between gap-6 py-2">
                      <dt>{metric.label}</dt>
                      <dd className="tabular-nums">{count(metric.value)}</dd>
                    </div>
                  )) ?? 'Unavailable'}
                </dl>
              </details>
            </div>
          </section>
          <section className="card bg-base-100 shadow-sm border border-base-300 lg:col-span-2">
            <div className="card-body">
              <h2 className="card-title">Revenue and contribution</h2>
              {snapshot.business ? (
                snapshot.business.cash.length ? (
                  <div className="overflow-x-auto">
                    <table className="table table-sm">
                      <thead>
                        <tr>
                          <th>Currency</th>
                          <th>Gross payments</th>
                          <th>Cash refunds</th>
                          <th>Cash orders</th>
                          <th>First payers</th>
                          <th>Repeat orders</th>
                          <th>Average order value</th>
                          <th>Cohort gross / signup</th>
                        </tr>
                      </thead>
                      <tbody>
                        {snapshot.business.cash.map((row) => (
                          <tr key={row.currency}>
                            <th>{row.currency}</th>
                            <td>{money(row.grossCents, row.currency)}</td>
                            <td title={`${row.refundCount} confirmed refund records`}>
                              {money(row.paidRefundsCents, row.currency)}
                            </td>
                            <td>{count(row.cashOrders)}</td>
                            <td>{count(row.firstPayers)}</td>
                            <td>{count(row.repeatOrders)}</td>
                            <td>
                              {money(
                                row.cashOrders ? row.grossCents / row.cashOrders : null,
                                row.currency,
                              )}
                            </td>
                            <td>
                              {money(
                                snapshot.business!.latest.registrations
                                  ? row.cohortGrossCents / snapshot.business!.latest.registrations
                                  : null,
                                row.currency,
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm">
                    No captured payments or documented refunds in this period.
                  </p>
                )
              ) : (
                <p className="text-sm">Unavailable</p>
              )}
              <p className="text-sm">
                EUR contribution for matched orders:{' '}
                {money(snapshot.contribution?.contributionCents ?? null, 'EUR')}
                {snapshot.contribution &&
                  ` · ${count(snapshot.contribution.matchedOrders)} of ${count(snapshot.contribution.cashOrders)} EUR cash orders`}
              </p>
              {snapshot.business?.cash.some((row) => row.unclassifiedOrders > 0) && (
                <p className="text-sm text-base-content/70">
                  {count(
                    snapshot.business.cash.reduce(
                      (total, row) => total + row.unclassifiedOrders,
                      0,
                    ),
                  )}{' '}
                  historical orders lack provider live/test evidence.
                </p>
              )}
            </div>
          </section>
          <section className="card bg-base-100 shadow-sm border border-base-300 lg:col-span-2">
            <div className="card-body">
              <h2 className="card-title">Attribution and coverage</h2>
              <ExternalMetrics rows={snapshot.external?.attribution} />
              <h3 className="font-semibold">Event delivery</h3>
              <p className="text-sm text-base-content/70">
                Eligible counts use original evidence. Delivery records submission to each
                destination. Export and attribution can arrive later.
              </p>
              {snapshot.coverage?.length ? (
                <div className="overflow-x-auto">
                  <table className="table table-sm">
                    <thead>
                      <tr>
                        {[
                          'Destination',
                          'Event',
                          'Actual',
                          'Eligible',
                          'Eligibility unknown',
                          'Suppressed',
                          'Delivered',
                          'Missing',
                          'Failed',
                          'Overdue',
                          'Duplicates',
                          'Missing session',
                        ].map((label) => (
                          <th key={label}>{label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.coverage.map((row) => (
                        <tr key={`${row.destination}-${row.event}`}>
                          <td>{row.destination}</td>
                          <th className="whitespace-nowrap">{row.event.replace(/_/g, ' ')}</th>
                          {[
                            row.actual,
                            row.eligible,
                            row.unknownEligibility,
                            row.suppressed,
                            row.delivered,
                            row.missing,
                            row.failed,
                            row.overdue,
                            row.duplicate,
                            row.missingSession,
                          ].map((value, index) => (
                            <td key={index} className="tabular-nums">
                              {count(value)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm">
                  {snapshot.coverage
                    ? 'No matching business events in this period.'
                    : 'Unavailable'}
                </p>
              )}
              {!!snapshot.external?.reconciliation?.length && (
                <ExternalMetrics rows={snapshot.external.reconciliation} />
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
