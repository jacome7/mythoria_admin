'use client';

import type { PrintPurchase } from '@/services/ticket-print-purchases';
import { FasterDeliveryBadge, TicketPrice } from '@/components/TicketPrice';
import Link from 'next/link';
import { eur } from '@/components/CustomerBalance';
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { formatAdminDate, formatAdminDateTime } from '@/lib/date-utils';
import {
  AdminPrintAddressFields,
  type AdminLuluShippingDefaults,
} from '@/components/AdminPrintDelivery';
import { classifyPrintOrder } from '@/lib/print-order-state';

interface LuluShippingQuote {
  shippingLevel: string;
  totalEur: number;
  perCopyEur: number;
  estimatedArrival?: { earliest: string; latest: string };
  printCostExclTaxEur?: number;
  shippingCostExclTaxEur?: number;
  totalTaxEur?: number;
}

interface LuluQuote extends LuluShippingQuote {
  confirmationId: string;
  podPackageId?: string;
  normalizedPageCount?: number;
  options?: LuluShippingQuote[];
  cheapestShippingLevel?: string;
  fastestShippingLevel?: string;
}

type PrinterDeliveryMethod = 'pickup' | 'ship';

interface PrintView {
  printRequestId?: string;
  title?: string;
  partner?: { id: string; name: string; email: string } | null;
  printerEmailDefaults?: {
    pickup: string;
    ship: string;
    deliveryMethod: PrinterDeliveryMethod;
  };
  provider: string;
  status: string;
  canCancelBeforeDispatch?: boolean;
  cancellationRequestedAt?: string;
  cancellation?: {
    at: string;
    actor: string;
    reason: string;
    creditsReturned: number;
    walletCentsReturned: number;
    notifyPurchaser: boolean;
  };
  cancellationRefund?: {
    externalCentsReturned: number;
    externalStatus: 'pending' | 'review' | null;
  };
  proofVersion: number;
  copies: number;
  binding: string;
  deliveryPriority?: 'normal' | 'faster';
  fasterDeliveryCredits?: number;
  fasterDeliveryCents?: number;
  payment?: {
    orderId: string;
    priceCents: number;
    walletCents: number;
    stripeCents: number;
  } | null;
  proofOnly?: boolean;
  adminOrder?: boolean;
  orderOrigin?: 'customer' | 'staff_proof' | 'admin_order';
  automaticReleaseQueued?: boolean;
  automaticPartnerRelease?: boolean;
  review?: {
    status: 'awaiting_response' | 'approved' | 'window_ended' | 'objection' | 'staff_review';
    deadline: string | null;
    sentAt?: string | null;
    approvedAt?: string | null;
    automaticLuluRelease?: boolean;
  };
  reviewIssues?: Array<{
    id: string;
    proofVersion: number;
    reason: string;
    reportedAt: string;
    urgency: 'hold' | 'urgent_review' | 'stale_version';
    resolvedAt?: string | null;
  }>;
  luluConfigured?: boolean;
  squareLuluBlockReason?: string | null;
  squareEdition?: {
    revision: string;
    manifest: { key: string; generation: string; sha256: string; bytes: number };
    podPackageId?: string;
    luluEnvironment?: string;
  };
  proof: {
    qaPassed: boolean;
    pageCount: number;
    sourcePageCount?: number;
    normalizedPageCount?: number;
    addedBlankPages?: number;
    coverDimensions?: { width: number; height: number };
    podPackageId?: string;
    interiorUrl: string | null;
    coverUrl: string | null;
    sentAt: string | null;
    supplierValidated?: boolean;
    issues?: string[];
    proofIdentity?: string;
    canAcceptLayout?: boolean;
    canForceAcceptLayout?: boolean;
    canFixLayout?: boolean;
    canRecheckLayout?: boolean;
    layoutAccepted?: {
      actor: string;
      acceptedAt: string;
      method?: 'forced';
      justification?: string;
      visualReviewConfirmed?: true;
    } | null;
    findings?: PrintFinding[];
    correction?: { available: boolean; attempts: string[]; algorithm: string };
  } | null;
  holdReason: string | null;
  quote: LuluQuote | null;
  vendor: {
    id?: string;
    reservationId?: string;
    status?: string;
    tracking: unknown;
    orderId?: string | number | null;
    environment?: 'sandbox' | 'production';
    createdAt?: string;
    unpaid?: boolean;
    cancelable?: boolean;
    lines?: {
      id?: string;
      external_id?: string | null;
      carrier_name?: string | null;
      carrier?: string | null;
      tracking_id?: string | null;
      tracking_urls?: string[] | null;
      status?: {
        name: string;
        changed?: string | null;
        messages?: {
          tracking_id?: string | null;
          carrier_name?: string | null;
          tracking_urls?: string[];
        } | null;
      } | null;
    }[];
    costs?: {
      currency: string;
      total?: number;
      amountExclTax?: string;
      fees: unknown[];
    };
  } | null;
  lastError: string | null;
  maxEurPerCopy: number;
  shippingAddress: ShippingAddress;
  purchaserEmail?: string | null;
  addressReview?: {
    proofVersion: number;
    suggested: Partial<
      Pick<
        ShippingAddress,
        'street1' | 'street2' | 'city' | 'postcode' | 'country_code' | 'state_code'
      >
    >;
  };
  taxIdPresent: boolean;
}

interface PrintFinding {
  code: string;
  severity: 'critical' | 'warning';
  chapterNumber?: number;
  pageNumbers?: number[];
  nonEmptyLineCount?: number;
}

interface ShippingAddress {
  name: string;
  street1: string;
  street2?: string;
  city: string;
  postcode: string;
  country_code: string;
  state_code?: string;
  phone_number: string;
  email: string;
}

const editableStatuses = ['pending', 'proof_ready', 'held', 'manual_review'];
const luluReconciliationStatuses = ['submitting', 'uncertain', 'submitted'];
const euro = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });

function estimatedArrival(quote: LuluShippingQuote) {
  const earliest = formatAdminDate(quote.estimatedArrival?.earliest);
  const latest = formatAdminDate(quote.estimatedArrival?.latest);
  if (!earliest || !latest) return 'Estimated arrival unknown';
  return `Estimated arrival ${earliest === latest ? earliest : `${earliest} – ${latest}`}`;
}

function LuluShippingChoices({
  quote,
  busy,
  select,
  refresh,
}: {
  quote: LuluQuote;
  busy: boolean;
  select?: (shippingLevel: string) => void;
  refresh?: () => void;
}) {
  const inputName = useId();
  const choices = Array.from(
    new Map(quote.options?.map((option) => [option.shippingLevel, option])).values(),
  );
  const cheapest = choices.find((option) => option.shippingLevel === quote.cheapestShippingLevel);

  return (
    <div className="space-y-2 text-sm">
      {select && choices.length > 0 ? (
        <fieldset className="space-y-2" disabled={busy}>
          <legend className="font-semibold">Lulu delivery options</legend>
          {choices.map((option, index) => {
            const isCheapest = option.shippingLevel === quote.cheapestShippingLevel;
            const isFastest = option.shippingLevel === quote.fastestShippingLevel;
            const optionId = `${inputName}-${index}`;
            const title =
              isCheapest && isFastest
                ? 'Cheapest and fastest tracked'
                : isCheapest
                  ? 'Cheapest tracked'
                  : isFastest
                    ? 'Fastest tracked'
                    : 'Tracked';
            const difference = cheapest
              ? (Math.round(option.totalEur * 100) - Math.round(cheapest.totalEur * 100)) / 100
              : null;
            return (
              <label
                key={option.shippingLevel}
                className="flex items-start gap-3 rounded-lg border border-base-300 p-3"
              >
                <input
                  className="radio radio-sm mt-0.5"
                  type="radio"
                  name={inputName}
                  aria-labelledby={`${optionId}-name`}
                  aria-describedby={`${optionId}-price ${optionId}-arrival`}
                  checked={option.shippingLevel === quote.shippingLevel}
                  onChange={() => select(option.shippingLevel)}
                />
                <span>
                  <span className="block font-semibold" id={`${optionId}-name`}>
                    {title} · {option.shippingLevel}
                  </span>
                  <span className="block" id={`${optionId}-price`}>
                    {euro.format(option.totalEur)} total including tax ·{' '}
                    {euro.format(option.perCopyEur)} per copy
                    {!isCheapest &&
                      difference !== null &&
                      ` · +${euro.format(difference)} vs cheapest`}
                  </span>
                  <span className="block" id={`${optionId}-arrival`}>
                    {estimatedArrival(option)}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
      ) : (
        <>
          <p>
            Lulu quote {euro.format(quote.totalEur)} total including tax ·{' '}
            {euro.format(quote.perCopyEur)} per copy · {quote.shippingLevel}
          </p>
          <p>{estimatedArrival(quote)}</p>
        </>
      )}
      {(quote.printCostExclTaxEur !== undefined ||
        quote.shippingCostExclTaxEur !== undefined ||
        quote.totalTaxEur !== undefined) && (
        <p className="text-xs text-base-content/70">
          Selected quote breakdown · print €{quote.printCostExclTaxEur ?? '—'} + shipping €
          {quote.shippingCostExclTaxEur ?? '—'} + tax €{quote.totalTaxEur ?? '—'}
        </p>
      )}
      {refresh && (
        <button className="btn btn-sm" type="button" onClick={refresh} disabled={busy}>
          Refresh Lulu delivery options
        </button>
      )}
    </div>
  );
}

function luluReleaseBlock(view: PrintView) {
  if (view.squareLuluBlockReason) return view.squareLuluBlockReason;
  if (view.luluConfigured === false) return 'Lulu is unavailable for this environment.';
  if (view.status !== 'proof_ready') return null;
  if (!view.proof?.supplierValidated) return 'This proof needs confirmed Lulu file validation.';
  if (!view.quote) return 'The current proof has no Lulu quote.';
  if (view.deliveryPriority === 'faster' && view.quote.shippingLevel !== 'GROUND')
    return 'Faster delivery requires a current Lulu GROUND quote.';
  if (
    view.maxEurPerCopy <= 0 ||
    Math.round(view.quote.totalEur * 100) > Math.round(view.maxEurPerCopy * 100) * view.copies
  )
    return 'The Lulu quote exceeds the current per-copy cost limit.';
  return null;
}

function luluTrackingUrls(vendor: PrintView['vendor']) {
  const tracking = Array.isArray(vendor?.tracking) ? vendor.tracking : [];
  const links = vendor?.lines?.flatMap((line) => [
    ...(line.tracking_urls ?? []),
    ...(line.status?.messages?.tracking_urls ?? []),
  ]);
  return [...new Set([...tracking, ...(links ?? [])])].filter(
    (url): url is string => typeof url === 'string' && /^https?:\/\//i.test(url),
  );
}

interface WorkspaceProps {
  controls?: ReactNode;
  customer?: { id?: string | null; name?: string; email?: string; phone?: string };
  description?: string;
  comments?: { createdAt: string; content: string; isInternal?: boolean }[];
  composer?: ReactNode;
}

function Activity({
  view,
  ticketCreatedAt,
  comments = [],
  composer,
}: Pick<WorkspaceProps, 'comments' | 'composer'> & {
  view: PrintView | null;
  ticketCreatedAt?: string;
}) {
  const events = [
    { at: ticketCreatedAt, label: 'Ticket created' },
    {
      at: view?.cancellationRequestedAt,
      label: 'Cancellation requested',
    },
    { at: view?.cancellation?.at, label: 'Order canceled' },
    ...(view?.reviewIssues ?? []).flatMap((issue) => [
      {
        at: issue.reportedAt,
        label: 'Customer feedback · Proof ' + issue.proofVersion,
        body: issue.resolvedAt ? issue.reason : undefined,
      },
      { at: issue.resolvedAt, label: 'Feedback reviewed · Proof ' + issue.proofVersion },
    ]),
    ...comments.map((comment) => ({
      at: comment.createdAt,
      label: comment.isInternal ? 'Internal note' : 'Ticket comment',
      body: comment.content,
    })),

    { at: view?.review?.approvedAt, label: 'Purchaser approved proof ' + view?.proofVersion },
    {
      at: view?.proof?.sentAt ?? view?.review?.sentAt,
      label: `Proof version ${view?.proofVersion} emailed`,
    },
    {
      at: view?.proof?.layoutAccepted?.acceptedAt,
      label: `Proof version ${view?.proofVersion} layout ${view?.proof?.layoutAccepted?.method === 'forced' ? 'force accepted' : 'accepted'} by ${view?.proof?.layoutAccepted?.actor}`,
      body: view?.proof?.layoutAccepted?.justification,
    },
    { at: view?.vendor?.createdAt, label: 'Lulu job created' },
    ...(view?.vendor?.lines?.map((line, index) => ({
      at: line.status?.changed,
      label: `Lulu line ${index + 1} changed to ${line.status?.name}`,
    })) ?? []),
  ]
    .flatMap((event) => {
      const { at, label } = event;
      const body = 'body' in event ? event.body : undefined;
      const formatted = formatAdminDateTime(at);
      return at && formatted ? [{ at, formatted, label, body }] : [];
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  return (
    <section className="space-y-4 rounded-box bg-base-100 p-5" id="ticket-comments">
      <h2 className="text-lg font-semibold">Activity</h2>
      {composer}
      <ol className="ml-1 border-l border-base-300">
        {events.map(({ at, formatted, label, body }, index) => (
          <li className="relative pl-5 pb-4 last:pb-0" key={at + label + index}>
            <span className="absolute -left-1 top-1.5 size-2 rounded-full bg-primary" />
            <div className="flex flex-wrap justify-between gap-1">
              <strong>{label}</strong>
              <time className="text-xs text-base-content/70" dateTime={at}>
                {formatted}
              </time>
            </div>
            {typeof body === 'string' && <p className="mt-1 whitespace-pre-wrap">{body}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function OrderProgress({ view }: { view: PrintView }) {
  const vendor = view.vendor?.status?.toUpperCase();
  const supplier = Boolean(
    view.vendor?.id ||
    vendor ||
    [
      'submitting',
      'submitted',
      'uncertain',
      'manual_dispatching',
      'manual_uncertain',
      'manual_sent',
    ].includes(view.status),
  );
  const current =
    vendor === 'SHIPPED' || vendor === 'DELIVERED'
      ? 3
      : supplier
        ? 2
        : view.proof?.sentAt ||
            view.review?.sentAt ||
            view.reviewIssues?.some(
              (issue) =>
                issue.proofVersion === view.proofVersion && issue.urgency !== 'stale_version',
            ) ||
            (view.status === 'proof_ready' && (view.adminOrder || view.proofOnly))
          ? 1
          : 0;
  if (view.status === 'cancelled') return null;
  return (
    <ol aria-label="Order progress" className="grid grid-cols-4 gap-1 sm:gap-3">
      {[
        'Proof preparation',
        view.adminOrder || view.proofOnly ? 'Staff review' : 'Customer review',
        'Printer',
        'Delivery',
      ].map((step, index) => (
        <li
          key={step}
          aria-current={current === index ? 'step' : undefined}
          className={`border-t-4 pt-2 text-xs sm:text-sm ${current === index ? 'border-primary font-bold' : current > index ? 'border-primary/40' : 'border-base-content/15 text-base-content/65'}`}
        >
          {step}
        </li>
      ))}
    </ol>
  );
}

function OrderDetails({
  view,
  ticketStatus,
  children,
}: {
  view: PrintView;
  ticketStatus: string;
  children?: ReactNode;
}) {
  return (
    <details className="rounded-lg border border-base-300 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Details</summary>
      {children}
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt>Support ticket status</dt>
        <dd>{ticketStatus}</dd>
        <dt>Mythoria fulfillment status</dt>
        <dd>{view.status}</dd>
        <dt>{view.provider === 'lulu' ? 'Lulu job status' : 'Manual dispatch outcome'}</dt>
        <dd>{view.vendor?.status ?? '—'}</dd>
        {view.lastError && (
          <>
            <dt>Latest service update</dt>
            <dd>{view.lastError}</dd>
          </>
        )}
        {view.squareEdition && (
          <>
            <dt>Square edition</dt>
            <dd className="break-all">{view.squareEdition.revision}</dd>
            <dt>Manifest generation</dt>
            <dd>{view.squareEdition.manifest.generation}</dd>
            <dt>Manifest SHA-256</dt>
            <dd className="break-all">{view.squareEdition.manifest.sha256}</dd>
          </>
        )}
      </dl>
      {view.proof && (
        <>
          <p>
            Proof version {view.proofVersion} · {view.proof.pageCount} pages
          </p>
          {view.proof.normalizedPageCount &&
            view.proof.normalizedPageCount !== view.proof.pageCount && (
              <p>Lulu normalized page count {view.proof.normalizedPageCount}</p>
            )}
          {view.proof.coverDimensions && (
            <p>
              Cover spread {view.proof.coverDimensions.width.toFixed(1)} ×{' '}
              {view.proof.coverDimensions.height.toFixed(1)} pt
            </p>
          )}
          {view.provider === 'lulu' && (
            <p>
              Lulu file validation {view.proof.supplierValidated ? 'passed' : 'pending'}
              {view.proof.podPackageId ? ` · SKU ${view.proof.podPackageId}` : ''}
            </p>
          )}
          {!!view.proof.issues?.length && <p>Quality checks {view.proof.issues.join(', ')}</p>}
          {!!view.proof.findings?.length && (
            <ul className="list-disc pl-5">
              {view.proof.findings.map((finding, index) => (
                <li key={`${finding.code}-${index}`}>
                  {finding.severity} · {finding.code}
                </li>
              ))}
            </ul>
          )}
          {view.proof.correction && (
            <p>
              {view.proof.correction.algorithm} · {view.proof.correction.attempts.join(', ')}
            </p>
          )}
        </>
      )}
    </details>
  );
}

class PrintCommandError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function command<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch('/api/admin/print', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result)
    throw new PrintCommandError(result?.error || 'Print command failed', response.status);
  return result.data as T;
}

export function PrintSettings() {
  const [provider, setProvider] = useState<'none' | 'lulu'>('none');
  const [limit, setLimit] = useState('');
  const [reviewHours, setReviewHours] = useState('24');
  const [automaticRelease, setAutomaticRelease] = useState(false);
  const [partnerRelease, setPartnerRelease] = useState(false);
  const [savedPartnerRelease, setSavedPartnerRelease] = useState(false);
  const [eligiblePartnerCount, setEligiblePartnerCount] = useState<number | null>(null);
  const [inboxVerified, setInboxVerified] = useState(false);
  const [hardcoverEnabled, setHardcoverEnabled] = useState<boolean>();
  const [groundEnabled, setGroundEnabled] = useState<boolean>();
  const [savedAvailability, setSavedAvailability] = useState<{
    hardcoverEnabled?: boolean;
    groundEnabled?: boolean;
  }>({});
  const [message, setMessage] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void command<{
      defaultProvider: 'none' | 'lulu';
      maxEurPerCopy: number;
      proofReviewHours?: number;
      automaticLuluRelease?: boolean;
      automaticPartnerRelease?: boolean;
      eligiblePartnerCount?: number | null;
      hardcoverEnabled?: boolean;
      groundEnabled?: boolean;
    }>({
      operation: 'getConfig',
    })
      .then((config) => {
        setProvider(config.defaultProvider);
        setLimit(String(config.maxEurPerCopy));
        setReviewHours(String(config.proofReviewHours ?? 24));
        setAutomaticRelease(config.automaticLuluRelease === true);
        setPartnerRelease(config.automaticPartnerRelease === true);
        setSavedPartnerRelease(config.automaticPartnerRelease === true);
        setEligiblePartnerCount(config.eligiblePartnerCount ?? null);
        setHardcoverEnabled(config.hardcoverEnabled);
        setGroundEnabled(config.groundEnabled);
        setSavedAvailability({
          hardcoverEnabled: config.hardcoverEnabled,
          groundEnabled: config.groundEnabled,
        });
        setLoaded(true);
      })
      .catch(() => setMessage('Print settings unavailable.'));
  }, []);
  const save = async () => {
    setSaving(true);
    try {
      const config = await command<{
        automaticPartnerRelease: boolean;
        eligiblePartnerCount: number | null;
        hardcoverEnabled?: boolean;
        groundEnabled?: boolean;
      }>({
        operation: 'setConfig',
        defaultProvider: provider,
        maxEurPerCopy: Number(limit),
        proofReviewHours: Number(reviewHours),
        automaticLuluRelease: provider === 'lulu' && automaticRelease,
        ...(partnerRelease !== savedPartnerRelease && { automaticPartnerRelease: partnerRelease }),
        ...(partnerRelease && !savedPartnerRelease && inboxVerified && { inboxVerified: true }),
        ...(hardcoverEnabled !== savedAvailability.hardcoverEnabled && { hardcoverEnabled }),
        ...(groundEnabled !== savedAvailability.groundEnabled && { groundEnabled }),
      });
      setHardcoverEnabled(config.hardcoverEnabled);
      setGroundEnabled(config.groundEnabled);
      setSavedAvailability({
        hardcoverEnabled: config.hardcoverEnabled,
        groundEnabled: config.groundEnabled,
      });
      setSavedPartnerRelease(config.automaticPartnerRelease === true);
      setPartnerRelease(config.automaticPartnerRelease === true);
      setEligiblePartnerCount(config.eligiblePartnerCount ?? null);
      setInboxVerified(false);
      setMessage('Print settings saved.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to save settings');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <h2 className="card-title">Print fulfillment settings</h2>
        <p>Default applies to future orders. Existing orders keep their selection.</p>
        <fieldset className="contents" disabled={!loaded || saving}>
          <label>
            Default provider{' '}
            <select
              className="select select-bordered"
              value={provider}
              onChange={(event) => {
                const nextProvider = event.target.value === 'lulu' ? 'lulu' : 'none';
                setProvider(nextProvider);
                setAutomaticRelease(nextProvider === 'lulu');
              }}
            >
              <option value="none">None / manual</option>
              <option value="lulu">Lulu</option>
            </select>
          </label>
          {hardcoverEnabled !== undefined && (
            <label className="flex gap-2 items-center">
              <input
                type="checkbox"
                className="checkbox"
                checked={hardcoverEnabled}
                onChange={(event) => setHardcoverEnabled(event.target.checked)}
              />
              Offer hardcover to eligible customers
            </label>
          )}
          {groundEnabled !== undefined && (
            <label className="flex gap-2 items-center">
              <input
                type="checkbox"
                className="checkbox"
                checked={groundEnabled}
                onChange={(event) => setGroundEnabled(event.target.checked)}
              />
              Offer Faster delivery where Lulu Ground is available
            </label>
          )}
          <p>
            Square hardcover checkout requires a recorded physical proof approval. Lulu also
            requires approval for its current environment and the verified product configuration.
            See the euro price catalogue in{' '}
            <Link href="/revenue/payments" className="link">
              Direct payments
            </Link>
            .
          </p>
          <label>
            Customer proof review period (hours){' '}
            <input
              className="input input-bordered"
              type="number"
              min="1"
              max="168"
              step="1"
              value={reviewHours}
              onChange={(event) => setReviewHours(event.target.value)}
            />
          </label>
          <label>
            <input
              className="checkbox"
              type="checkbox"
              disabled={provider !== 'lulu'}
              checked={provider === 'lulu' && automaticRelease}
              onChange={(event) => setAutomaticRelease(event.target.checked)}
            />{' '}
            Automatically send eligible paid orders to Lulu
          </label>
          <p>
            Set up Auto Pay on your Lulu account before saving. Paid customer orders go to Lulu
            after the review period, or sooner if the purchaser approves online. A reported problem
            pauses the order. Staff proofs and Admin orders are released manually.
          </p>
          <label className="flex gap-2">
            <input
              className="checkbox"
              type="checkbox"
              checked={partnerRelease}
              disabled={!savedPartnerRelease && eligiblePartnerCount === null}
              onChange={(event) => {
                setPartnerRelease(event.target.checked);
                setInboxVerified(false);
              }}
            />
            Automatically email assigned print partners for eligible paid orders
          </label>
          <p>
            Orders send after online approval or when the review period ends. This includes existing
            orders.{' '}
            {eligiblePartnerCount === null
              ? 'Backlog count unavailable. Refresh before enabling.'
              : `${eligiblePartnerCount} ${eligiblePartnerCount === 1 ? 'order is' : 'orders are'} currently eligible.`}
          </p>
          {partnerRelease && !savedPartnerRelease && (
            <label className="flex gap-2">
              <input
                className="checkbox"
                type="checkbox"
                checked={inboxVerified}
                onChange={(event) => setInboxVerified(event.target.checked)}
              />
              I verified that the support inbox is processing purchaser objections and holds.
            </label>
          )}
          <label>
            Maximum landed EUR per copy{' '}
            <input
              className="input input-bordered"
              type="number"
              min={provider === 'lulu' ? 0.01 : 0}
              step="0.01"
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
            />
          </label>
          <button
            className="btn btn-primary"
            onClick={() => void save()}
            disabled={
              !limit.trim() ||
              !Number.isInteger(Number(reviewHours)) ||
              Number(reviewHours) < 1 ||
              Number(reviewHours) > 168 ||
              !Number.isFinite(Number(limit)) ||
              Number(limit) < 0 ||
              Number(limit) > 99999999.99 ||
              (partnerRelease &&
                !savedPartnerRelease &&
                (!inboxVerified || eligiblePartnerCount === null)) ||
              (provider === 'lulu' && Number(limit) < 0.01)
            }
          >
            Save settings
          </button>
        </fieldset>
        {message && <p role="status">{message}</p>}
      </div>
    </div>
  );
}

interface PrinterPreview {
  toEmail: string;
  subject: string;
  bodyText: string;
  previewId: string;
  downloadLinks?: { interior: string; cover: string };
  files: string[];
}

function ManualPrint({
  ticketId,
  view,
  busy,
  ready,
  reviewPending,
  urgentReleaseAvailable,
  run,
}: {
  ticketId: string;
  view: PrintView;
  busy: boolean;
  ready: boolean;
  reviewPending: boolean;
  urgentReleaseAvailable: boolean;
  run: (operation: string, extra?: Record<string, unknown>) => Promise<void>;
}) {
  const [printers, setPrinters] = useState<{ id: string; name: string; email: string }[]>([]);
  const [partnerId, setPartnerId] = useState(view.partner?.id ?? '');
  const [subject, setSubject] = useState(
    (view.proofOnly ? 'Prova de impressão' : 'Livro para impressão') +
      (view.title ? ` — ${view.title}` : ''),
  );
  const [selectedDeliveryMethod, setSelectedDeliveryMethod] = useState<PrinterDeliveryMethod>();
  const [bodyEdits, setBodyEdits] = useState<
    Partial<Record<PrinterDeliveryMethod | 'legacy', string>>
  >({});
  const [preview, setPreview] = useState<PrinterPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [message, setMessage] = useState('');
  const [checkedInbox, setCheckedInbox] = useState(false);
  const [urgentOpen, setUrgentOpen] = useState(false);
  const [urgentReason, setUrgentReason] = useState('');
  const reviewPendingId = useId();
  const urgentReleaseId = useId();
  const deliveryMethodName = useId();
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/admin/partners', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Could not load printer partners');
        return response.json();
      })
      .then((result) => {
        if (controller.signal.aborted) return;
        const list = (result.data || []).filter(
          (partner: { type: string; status: string; email?: string }) =>
            partner.type === 'printer' && partner.status === 'active' && partner.email,
        );
        setPrinters(list);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMessage('Could not load printer partners.');
      });
    return () => controller.abort();
  }, []);
  const closeUrgentRelease = () => {
    setUrgentOpen(false);
    setUrgentReason('');
    setCheckedInbox(false);
  };
  const clearPreview = () => {
    setPreview(null);
    closeUrgentRelease();
  };
  const defaults = view.printerEmailDefaults;
  const deliveryMethod = defaults && (selectedDeliveryMethod ?? defaults.deliveryMethod);
  const bodyKey = deliveryMethod ?? 'legacy';
  const bodyText = bodyEdits[bodyKey] ?? (deliveryMethod ? (defaults?.[deliveryMethod] ?? '') : '');
  const draft = {
    subject,
    bodyText,
    proofVersion: view.proofVersion,
    ...(deliveryMethod && { deliveryMethod }),
  };
  const send = (previewId: string, reason?: string) => {
    clearPreview();
    void run('sendPrinter', {
      ...draft,
      previewId,
      checkedInbox: true,
      ...(reason && { urgentReason: reason }),
    });
  };
  const previewEmail = async () => {
    setPreviewing(true);
    clearPreview();
    setMessage('');
    try {
      setPreview(
        await command<PrinterPreview>({ operation: 'previewPrinter', ticketId, ...draft }),
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Email preview could not be loaded.');
    } finally {
      setPreviewing(false);
    }
  };
  const activePartner = printers.find((printer) => printer.id === partnerId);
  const assigned = Boolean(
    activePartner &&
    view.partner?.id === activePartner.id &&
    view.partner.name === activePartner.name &&
    view.partner.email === activePartner.email,
  );
  const inboxCheck = (
    <label className="flex gap-2">
      <input
        type="checkbox"
        checked={checkedInbox}
        onChange={(event) => setCheckedInbox(event.target.checked)}
      />
      {view.proofOnly || view.adminOrder
        ? 'I reviewed proof version'
        : 'I checked the inbox and reviewed proof version'}{' '}
      {view.proofVersion}.
    </label>
  );
  return (
    <fieldset className="space-y-2" disabled={busy || previewing}>
      <legend className="font-semibold">Print partner email</legend>
      {reviewPending && (
        <p id={reviewPendingId}>
          Standard sending opens when the purchaser approves the proof or the review window ends.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Printer"
          className="select select-bordered select-sm"
          value={partnerId}
          onChange={(event) => {
            setPartnerId(event.target.value);
            clearPreview();
          }}
        >
          <option value="">Select printer</option>
          {view.partner && !printers.some((printer) => printer.id === view.partner?.id) && (
            <option value={view.partner.id} disabled>
              {view.partner.name} (unavailable)
            </option>
          )}
          {printers.map((printer) => (
            <option key={printer.id} value={printer.id}>
              {printer.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-sm"
          disabled={!activePartner || assigned}
          onClick={() => void run('assignPrinter', { partnerId, proofVersion: view.proofVersion })}
        >
          Save printer
        </button>
      </div>
      {assigned && view.status !== 'preparing' && view.proof?.qaPassed && (
        <>
          {deliveryMethod && (
            <fieldset className="space-y-1">
              <legend>Delivery method</legend>
              <div className="flex flex-wrap gap-4">
                {(
                  [
                    ['pickup', 'Pickup'],
                    ['ship', 'Ship to customer'],
                  ] as const
                ).map(([method, label]) => (
                  <label key={method} className="flex items-center gap-2">
                    <input
                      type="radio"
                      className="radio radio-sm"
                      name={deliveryMethodName}
                      checked={deliveryMethod === method}
                      onChange={() => {
                        setSelectedDeliveryMethod(method);
                        clearPreview();
                      }}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="block">
            Email subject
            <input
              className="input input-bordered input-sm w-full"
              value={subject}
              maxLength={200}
              onChange={(event) => {
                setSubject(event.target.value);
                clearPreview();
              }}
            />
          </label>
          <label className="block">
            {deliveryMethod ? 'Email body' : 'Additional message to printer'}
            <textarea
              className="textarea textarea-bordered w-full"
              rows={deliveryMethod ? 10 : undefined}
              value={bodyText}
              maxLength={5000}
              onChange={(event) => {
                const text = event.target.value;
                setBodyEdits((edits) => ({ ...edits, [bodyKey]: text }));
                clearPreview();
              }}
            />
          </label>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!subject.trim() || Boolean(deliveryMethod && !bodyText.trim())}
            onClick={() => void previewEmail()}
          >
            {previewing ? 'Loading email preview…' : 'Preview printer email'}
          </button>
          {preview && (
            <div className="space-y-2 rounded-box border border-base-300 p-3">
              <p>To {preview.toEmail}</p>
              <p className="font-semibold">{preview.subject}</p>
              <p className="whitespace-pre-wrap break-words">{preview.bodyText}</p>
              {deliveryMethod && (
                <p className="text-sm">Gmail appends the configured signature when sending.</p>
              )}
              {preview.downloadLinks ? (
                <ul>
                  <li>
                    <a
                      href={preview.downloadLinks.interior}
                      target="_blank"
                      rel="noreferrer"
                      className="link"
                    >
                      Interior PDF link
                    </a>
                  </li>
                  <li>
                    <a
                      href={preview.downloadLinks.cover}
                      target="_blank"
                      rel="noreferrer"
                      className="link"
                    >
                      Cover PDF link
                    </a>
                  </li>
                </ul>
              ) : (
                <p>PDF attachments {preview.files.join(' · ')}</p>
              )}
              {ready && inboxCheck}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!ready || !checkedInbox}
                aria-describedby={reviewPending ? reviewPendingId : undefined}
                onClick={() => send(preview.previewId)}
              >
                Send print request
              </button>
              {urgentReleaseAvailable && (
                <div className="space-y-2 border-t border-base-300 pt-2">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-expanded={urgentOpen}
                    aria-controls={urgentReleaseId}
                    onClick={() => (urgentOpen ? closeUrgentRelease() : setUrgentOpen(true))}
                  >
                    {urgentOpen ? 'Close urgent release' : 'Urgent release options'}
                  </button>
                  <div id={urgentReleaseId} hidden={!urgentOpen} className="space-y-2">
                    <p className="alert alert-warning">
                      Sending now ends the purchaser’s opportunity to approve the proof before
                      dispatch. The printer may start production immediately.
                    </p>
                    {inboxCheck}
                    <label className="block">
                      Reason for urgent release (10–500 characters)
                      <textarea
                        className="textarea textarea-bordered w-full"
                        required
                        minLength={10}
                        maxLength={500}
                        value={urgentReason}
                        onChange={(event) => setUrgentReason(event.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn btn-warning btn-sm"
                      disabled={!checkedInbox || urgentReason.trim().length < 10}
                      onClick={() => send(preview.previewId, urgentReason.trim())}
                    >
                      Send urgent print request
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
    </fieldset>
  );
}

function findingMessage(finding: PrintFinding) {
  const chapter = finding.chapterNumber ? `Chapter ${finding.chapterNumber}` : 'A chapter';
  const page = finding.pageNumbers?.length === 1 ? ` on page ${finding.pageNumbers[0]}` : '';
  switch (finding.code) {
    case 'image_below_300_ppi':
      return 'An image is below 300 PPI.';
    case 'chapter_start_not_detected':
      return `The opening of ${chapter.toLowerCase()} could not be found in the interior PDF.`;
    case 'chapter_start_even_page':
      return `${chapter} starts on an even-numbered page${page ? ` (${finding.pageNumbers?.[0]})` : ''}. Chapters must open on a right-hand page.`;
    case 'chapter_sparse_last_page': {
      const lines = finding.nonEmptyLineCount;
      const count = lines === 1 ? 'one line' : lines === 2 ? 'two lines' : `${lines} lines`;
      return lines === undefined
        ? `${chapter} has a sparse ending${page}.`
        : `${chapter} ends with just ${count}${page}.`;
    }
    case 'missing_content':
    case 'content_validation':
      return `Expected book content could not be verified${page}. Check the PDF against the manuscript.`;
    case 'chapter_content_missing': {
      const [firstPage, lastPage] = finding.pageNumbers ?? [];
      const range = lastPage === undefined ? page : ` on pages ${firstPage}–${lastPage}`;
      return `The full text of ${chapter.toLowerCase()} could not be verified${range}.`;
    }
    case 'chapter_illustrations_missing':
      return 'A chapter illustration is missing from the interior PDF.';
    case 'corrupt_pdf':
    case 'pdf_invalid':
      return 'A print PDF could not be read. Generate a valid PDF before release.';
    case 'safe_margin_violation':
      return finding.chapterNumber
        ? `${chapter} has content outside the safe print margins${page}.`
        : `Content falls outside the safe print margins${page}.`;
    case 'unexpected_blank_page':
      return `The interior PDF has an unexpected blank page${page ? ` (${finding.pageNumbers?.[0]})` : ''}.`;
    case 'cover_geometry_invalid':
    case 'cover_size_invalid':
      return 'The cover PDF has the wrong dimensions for this book.';
    case 'cover_title_missing':
      return 'The book title is missing from the cover.';
    case 'cover_logo_missing':
      return 'The Mythoria logo is missing from the back cover.';
    case 'cover_qr_missing':
      return 'The QR code is missing from the back cover.';
    case 'spine_text_not_allowed':
      return 'The cover spine has text, but this book has fewer than 60 pages.';
    case 'double_spaces_detected':
      return `Consecutive spaces appear in the chapter text${page}.`;
    case 'inline_font_size_override':
      return `Some chapter text uses a different font size${page}.`;
    default:
      if (finding.code.startsWith('cover_'))
        return 'Inspect the cover PDF for a print quality issue.';
      return finding.severity === 'critical'
        ? `A print defect was found${page}. Correct it before releasing this proof.`
        : `Review the layout${page} before sending this proof.`;
  }
}

function ProofLayout({
  proof,
  proofVersion,
  editable,
  busy,
  run,
}: {
  proof: NonNullable<PrintView['proof']>;
  proofVersion: number;
  editable: boolean;
  busy: boolean;
  run: (operation: string, extra?: Record<string, unknown>) => Promise<void>;
}) {
  const findings = proof.findings ?? [];
  const criticalFindings = findings.filter((finding) => finding.severity === 'critical');
  const warnings = findings.filter((finding) => finding.severity === 'warning');
  const orderedFindings = proof.layoutAccepted
    ? criticalFindings
    : [...criticalFindings, ...warnings];
  const hasCriticalFinding = criticalFindings.length > 0;
  const isCoverFinding = (finding: PrintFinding) =>
    finding.code.startsWith('cover_') || finding.code === 'spine_text_not_allowed';
  const coverFinding = orderedFindings.some(isCoverFinding);
  const interiorPages = Array.from(
    new Set(
      orderedFindings.flatMap((finding) =>
        isCoverFinding(finding) ? [] : (finding.pageNumbers ?? []),
      ),
    ),
  );
  const interiorUrl = proof.interiorUrl;
  const proofIdentity = proof.proofIdentity;
  const canAccept =
    editable &&
    proofIdentity &&
    !hasCriticalFinding &&
    proof.canAcceptLayout &&
    !proof.layoutAccepted;
  const canFix = editable && proofIdentity && !hasCriticalFinding && proof.canFixLayout;
  const canRecheck = editable && proofIdentity && proof.canRecheckLayout;
  const forceAccepted = proof.layoutAccepted?.method === 'forced';
  const canForceAccept =
    editable &&
    proofIdentity &&
    interiorUrl &&
    proof.coverUrl &&
    proof.canForceAcceptLayout &&
    !proof.layoutAccepted &&
    hasCriticalFinding &&
    criticalFindings.every((finding) => finding.code === 'chapter_content_missing');
  return (
    <section className="space-y-2" aria-label="Current proof">
      {(!proof.interiorUrl || !proof.coverUrl) && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg bg-warning/15 p-3"
        >
          <p>
            {!proof.interiorUrl && !proof.coverUrl
              ? 'Both PDF previews are unavailable.'
              : !proof.interiorUrl
                ? 'The interior PDF preview is unavailable.'
                : 'The cover PDF preview is unavailable.'}{' '}
            Review both files before releasing the order.
          </p>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={() => void run('get')}
          >
            Retry PDF previews
          </button>
        </div>
      )}
      {orderedFindings.length > 0 && (
        <ul className="list-disc space-y-1 pl-5">
          {orderedFindings.map((finding, index) => (
            <li key={`${finding.code}-${index}`}>
              <strong>
                {forceAccepted && finding.code === 'chapter_content_missing'
                  ? 'Accepted by visual review'
                  : finding.severity === 'critical'
                    ? 'Blocks printing'
                    : 'Warning'}
              </strong>
              {' · '}
              <span>{findingMessage(finding)}</span>
            </li>
          ))}
        </ul>
      )}
      {forceAccepted ? (
        <div className="space-y-1 rounded-box bg-base-200 p-3">
          <p>Layout force accepted for proof version {proofVersion}.</p>
          <p>Visually reviewed by {proof.layoutAccepted?.actor}.</p>
          <p>{proof.layoutAccepted?.justification}</p>
        </div>
      ) : (
        proof.layoutAccepted && <p>Layout accepted for proof version {proofVersion}.</p>
      )}
      {canAccept && warnings.some((finding) => finding.code === 'inline_font_size_override') && (
        <p>Check that the affected text is readable before accepting the layout.</p>
      )}
      {canAccept && (
        <p>
          Accepting resumes preparation. For customer orders, the purchaser receives the proof by
          email once the remaining checks pass.
        </p>
      )}
      {!findings.length && proof.issues?.includes('image_below_300_ppi') && (
        <p>An image is below 300 PPI.</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {interiorUrl &&
          interiorPages.map((page) => (
            <a
              key={page}
              className="link"
              href={`${interiorUrl.split('#')[0]}#page=${page}`}
              target="_blank"
              rel="noreferrer"
            >
              View page {page}
            </a>
          ))}
        {coverFinding && proof.coverUrl && (
          <a className="link" href={proof.coverUrl} target="_blank" rel="noreferrer">
            View cover
          </a>
        )}
        {canRecheck && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => void run('recheckLayout', { proofVersion, proofIdentity })}
          >
            Recheck current proof
          </button>
        )}
        {canFix && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => void run('fixLayout', { proofVersion, proofIdentity })}
          >
            Fix automatically
          </button>
        )}
        {canAccept && (
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={() => void run('acceptLayout', { proofVersion, proofIdentity })}
          >
            Accept current layout
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        {interiorUrl && (
          <a className="link" href={interiorUrl} target="_blank" rel="noreferrer">
            Interior proof
          </a>
        )}
        {proof.coverUrl && (
          <a className="link" href={proof.coverUrl} target="_blank" rel="noreferrer">
            Cover proof
          </a>
        )}
      </div>
      {canForceAccept && (
        <ForceAcceptLayoutForm
          proofVersion={proofVersion}
          proofIdentity={proofIdentity}
          busy={busy}
          run={run}
        />
      )}
    </section>
  );
}

function ForceAcceptLayoutForm({
  proofVersion,
  proofIdentity,
  busy,
  run,
}: {
  proofVersion: number;
  proofIdentity: string;
  busy: boolean;
  run: (operation: string, extra?: Record<string, unknown>) => Promise<void>;
}) {
  const [visualReviewConfirmed, setVisualReviewConfirmed] = useState(false);
  const [justification, setJustification] = useState('');

  return (
    <div className="space-y-3 rounded-box border border-warning bg-warning/10 p-3">
      <h3 className="font-semibold">Manual chapter text verification</h3>
      <p>
        Force acceptance waives the automated chapter text verification failure for this proof.
        Preparation resumes and, for customer orders, the purchaser receives the proof by email once
        the remaining checks pass.
      </p>
      <label className="flex items-start gap-2">
        <input
          className="checkbox checkbox-sm"
          type="checkbox"
          checked={visualReviewConfirmed}
          disabled={busy}
          onChange={(event) => setVisualReviewConfirmed(event.target.checked)}
        />
        <span>
          I visually checked the complete affected chapters against the manuscript and confirm all
          chapter text is present and readable.
        </span>
      </label>
      <label className="block space-y-1">
        <span>Justification (required, internal)</span>
        <textarea
          className="textarea textarea-bordered w-full"
          maxLength={1000}
          value={justification}
          disabled={busy}
          onChange={(event) => setJustification(event.target.value)}
        />
      </label>
      <button
        className="btn btn-warning btn-sm"
        type="button"
        disabled={busy || !visualReviewConfirmed || !justification.trim()}
        onClick={() => {
          void run('forceAcceptLayout', {
            proofVersion,
            proofIdentity,
            justification: justification.trim(),
            visualReviewConfirmed: true,
          });
          setVisualReviewConfirmed(false);
        }}
      >
        Force accept layout
      </button>
    </div>
  );
}

export function PrintFulfillment({
  printPurchase,
  onDispatched,
  ticketId,
  ticketStatus,
  ticketCreatedAt,
  controls,
  customer,
  description,
  comments,
  composer,
  owner,
  details,
}: {
  ticketId: string;
  ticketStatus: string;
  printPurchase?: PrintPurchase;
  ticketCreatedAt?: string;
  owner?: ReactNode;
  details?: ReactNode;
  onDispatched?: () => void;
} & WorkspaceProps) {
  const [view, setView] = useState<PrintView | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const commandInFlight = useRef(false);
  const [activeOperation, setActiveOperation] = useState('');
  const [reason, setReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [cancelExpandedFor, setCancelExpandedFor] = useState<string | null>(null);
  const cancelFormId = useId();
  const [retryReason, setRetryReason] = useState('');
  const [verifiedNotSent, setVerifiedNotSent] = useState(false);
  const [checkedInbox, setCheckedInbox] = useState(false);
  const [amount, setAmount] = useState('');
  const [correctedRevision, setCorrectedRevision] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const run = useCallback(
    async (operation: string, extra: Record<string, unknown> = {}) => {
      if (commandInFlight.current) return;
      commandInFlight.current = true;
      setBusy(true);
      setActiveOperation(operation);
      setMessage('');
      setCheckedInbox(false);
      setAmount('');
      try {
        const result = await command<PrintView>({ operation, ticketId, ...extra });
        setView((previous) =>
          result.printRequestId &&
          previous?.printRequestId === result.printRequestId &&
          result.payment === undefined
            ? { ...result, payment: previous.payment }
            : result,
        );
        if (result.status === 'manual_sent' || result.status === 'submitted') {
          onDispatched?.();
        }
        if (operation === 'cancelBeforeDispatch') setCancelExpandedFor(null);
        if (operation === 'retryPrinter') {
          setVerifiedNotSent(false);
          setRetryReason('');
        }
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Print command failed');
        if (
          operation === 'sendPrinter' ||
          (error instanceof PrintCommandError &&
            error.status === 409 &&
            [
              'selectShipping',
              'refreshShipping',
              'submit',
              'revise',
              'acceptLayout',
              'forceAcceptLayout',
              'fixLayout',
              'recheckLayout',
              'assignPrinter',
              'retryPrinter',
            ].includes(operation))
        ) {
          const updated = await command<PrintView>({ operation: 'get', ticketId }).catch(
            () => null,
          );
          if (updated) setView(updated);
        }
      } finally {
        commandInFlight.current = false;
        setBusy(false);
        setActiveOperation('');
      }
    },
    [ticketId, onDispatched],
  );
  useEffect(() => {
    let current = true;
    void command<PrintView>({ operation: 'get', ticketId })
      .then((result) => {
        if (current) setView(result);
      })
      .catch((error: unknown) => {
        if (current)
          setMessage(error instanceof Error ? error.message : 'Could not load fulfillment');
      });
    return () => {
      current = false;
    };
  }, [ticketId]);
  const closed = ticketStatus === 'closed' || ticketStatus === 'resolved';
  const status = view?.status;
  const awaitingAutomaticRelease = Boolean(
    (view?.automaticReleaseQueued || view?.automaticPartnerRelease) && status === 'proof_ready',
  );
  useEffect(() => {
    if (
      closed ||
      busy ||
      !status ||
      (!awaitingAutomaticRelease &&
        !['pending', 'preparing', 'submitting', 'manual_dispatching'].includes(status))
    ) {
      return;
    }
    let current = true;
    let refreshing = false;
    const timer = setInterval(
      () => {
        if (refreshing) return;
        refreshing = true;
        void command<PrintView>({ operation: 'get', ticketId })
          .then((result) => {
            if (current) setView(result);
          })
          .catch(() => {})
          .finally(() => {
            refreshing = false;
          });
      },
      awaitingAutomaticRelease ? 15000 : 4000,
    );
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [closed, busy, ticketId, status, awaitingAutomaticRelease]);
  const quote = view?.quote;
  const fasterDelivery = view?.deliveryPriority === 'faster';
  const skipInboxCheck = Boolean(view?.proofOnly || view?.adminOrder);
  const releaseBlock = view?.provider === 'lulu' ? luluReleaseBlock(view) : null;
  const hasVendor = Boolean(view?.vendor?.id || view?.vendor?.status);
  const orderState = view
    ? classifyPrintOrder({
        ticketStatus,
        fulfillmentStatus: view.status,
        vendorStatus: view.vendor?.status,
        vendorCreatedAt: view.vendor?.createdAt,
        hasVendor,
        urgentReview: view.reviewIssues?.some(
          (issue) => issue.urgency === 'urgent_review' && !issue.resolvedAt,
        ),
        reviewCleared: view.review?.status === 'approved' || view.review?.status === 'window_ended',
        automaticReleaseScheduled: awaitingAutomaticRelease,
        releaseStopped: Boolean(view.lastError && !awaitingAutomaticRelease),
        provider: view.provider,
        purpose:
          view.orderOrigin ??
          (view.proofOnly ? 'staff_proof' : view.adminOrder ? 'admin_order' : 'customer'),
        held: Boolean(view.holdReason),
        cancellationRequested: Boolean(view.cancellationRequestedAt),
        proofSent: Boolean(view.proof?.sentAt),
        qaPassed: view.proof?.qaPassed,
        hasQuote: Boolean(quote),
        blockReason: releaseBlock,
      })
    : null;
  const canManageOrder = Boolean(
    view &&
    !closed &&
    !view.cancellationRequestedAt &&
    !hasVendor &&
    orderState?.stage !== 'supplier',
  );
  const editable = canManageOrder && Boolean(status && editableStatuses.includes(status));
  const canAssignPrinter = canManageOrder && (editable || status === 'preparing');
  const onHold = status === 'held' || Boolean(view?.holdReason);
  const luluSelectionBlock =
    view?.squareLuluBlockReason ||
    (view?.luluConfigured === false ? 'Lulu is unavailable for this environment.' : null);
  const mayPrepare =
    editable &&
    !onHold &&
    (!fasterDelivery || view?.provider === 'lulu') &&
    view?.proof?.qaPassed !== false &&
    (status === 'pending' ||
      status === 'manual_review' ||
      (view?.provider === 'lulu' && status === 'proof_ready' && !view.proof?.supplierValidated));
  const proofReady =
    editable &&
    view?.status === 'proof_ready' &&
    view.proof?.qaPassed &&
    (Boolean(view.proof.sentAt) || skipInboxCheck) &&
    !onHold;
  const ready =
    proofReady &&
    (skipInboxCheck ||
      view?.review?.status === 'approved' ||
      view?.review?.status === 'window_ended');
  const reviewPending =
    proofReady && !skipInboxCheck && view?.review?.status === 'awaiting_response';
  const urgentReleaseAvailable =
    reviewPending &&
    !view.vendor &&
    (view.orderOrigin === undefined || view.orderOrigin === 'customer') &&
    !view.reviewIssues?.some(
      (issue) =>
        issue.proofVersion === view.proofVersion &&
        !issue.resolvedAt &&
        issue.urgency !== 'stale_version',
    );
  const needsFreshReview = Boolean(
    editable &&
    !onHold &&
    !skipInboxCheck &&
    view?.proof?.qaPassed &&
    view.proof.sentAt &&
    (!view.review || view.review.status === 'staff_review'),
  );
  const canReviewLayout = Boolean(
    editable &&
    !onHold &&
    status === 'manual_review' &&
    (view?.proof?.canForceAcceptLayout ||
      ((view?.proof?.canAcceptLayout || view?.proof?.canFixLayout) &&
        !view.proof.findings?.some((finding) => finding.severity === 'critical'))),
  );
  const canManageLuluShipping =
    editable &&
    view?.provider === 'lulu' &&
    view.status === 'proof_ready' &&
    view.proof?.qaPassed &&
    !onHold &&
    !luluSelectionBlock &&
    view.proof.supplierValidated;
  const vendorStatusUpper = view?.vendor?.status?.toUpperCase();
  const isUnpaid = Boolean(view?.vendor?.unpaid || vendorStatusUpper === 'UNPAID');
  const isCanceled = vendorStatusUpper === 'CANCELED' || vendorStatusUpper === 'CANCELLED';
  const needsSupplierFollowUp =
    isCanceled || vendorStatusUpper === 'ERROR' || vendorStatusUpper === 'REJECTED';
  const isProductionDelayed = vendorStatusUpper === 'PRODUCTION_DELAYED';
  const mayReconcileLulu =
    view?.provider === 'lulu' && status && luluReconciliationStatuses.includes(status);
  const luluSubmissionUnconfirmed = status !== 'submitted' || !hasVendor;
  const trackingUrls = luluTrackingUrls(view?.vendor ?? null);
  const reservationId = view?.vendor?.reservationId;
  const pendingFeedback = view?.reviewIssues?.some((issue) => !issue.resolvedAt);
  const attention = onHold || pendingFeedback || orderState?.group === 'needs_attention';
  const showDescription =
    description &&
    !/^User requested print for story ID:\s*[a-f0-9-]{36}\.?$/i.test(description.trim());
  return (
    <div className="space-y-5 text-sm wrap-anywhere">
      <header className="space-y-2">
        {(printPurchase?.faster || fasterDelivery) && <FasterDeliveryBadge />}
        <h1 className="text-2xl sm:text-3xl font-bold">{view?.title || 'Print order'}</h1>
        {view && (
          <p>
            {view.printRequestId && `Order #${view.printRequestId.slice(0, 8).toUpperCase()} · `}
            {view.copies} {view.copies === 1 ? 'copy' : 'copies'} · {view.binding}
            {view.squareEdition ? ' · Square (8.5 × 8.5 in)' : ' · A5'}
            {' · '}
            {fasterDelivery ? 'Faster delivery · Lulu Ground' : 'Normal delivery'}
            {fasterDelivery && typeof view.fasterDeliveryCents === 'number'
              ? ` · €${(view.fasterDeliveryCents / 100).toFixed(2)} per order`
              : fasterDelivery &&
                !!view.fasterDeliveryCredits &&
                ` · ${view.fasterDeliveryCredits} legacy ${view.fasterDeliveryCredits === 1 ? 'credit' : 'credits'} per order`}
          </p>
        )}
        <div className="flex flex-wrap gap-3 items-center">
          {controls}
          <div className="sm:ml-auto">{owner}</div>
        </div>
        {printPurchase && <TicketPrice purchase={printPurchase} />}
        {showDescription && <p className="whitespace-pre-wrap">{description}</p>}
      </header>
      {message && (
        <p role="alert" className="alert alert-error">
          {message}
        </p>
      )}
      {!view &&
        (message ? (
          <button
            type="button"
            className="btn btn-sm self-start"
            disabled={busy}
            onClick={() => void run('get')}
          >
            Retry loading order
          </button>
        ) : (
          <p role="status">Loading print order…</p>
        ))}

      {view && <OrderProgress view={view} />}
      <div className="grid gap-5 lg:grid-cols-3 items-start">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          {view && (
            <>
              <section
                className={`space-y-4 rounded-box bg-base-100 p-4 sm:p-6 border ${attention ? 'border-warning' : 'border-base-300'}`}
              >
                <div className="space-y-2" role="status">
                  {attention && (
                    <span className="badge badge-warning">
                      {onHold ? 'On hold' : 'Needs attention'}
                    </span>
                  )}
                  <h2 className="text-xl font-semibold">
                    {canReviewLayout ? 'Review the current proof layout' : orderState?.label}
                  </h2>
                  {view.holdReason && <p>{view.holdReason}</p>}
                  {view.lastError &&
                    view.lastError !== view.holdReason &&
                    view.status !== 'cancelled' && <p className="text-error">{view.lastError}</p>}
                </div>
                {activeOperation === 'fixLayout' ||
                status === 'pending' ||
                status === 'preparing' ? (
                  <p role="status">Preparing and checking the proof files…</p>
                ) : activeOperation === 'acceptLayout' ||
                  activeOperation === 'forceAcceptLayout' ? (
                  <p role="status">Recording layout acceptance…</p>
                ) : activeOperation === 'recheckLayout' ? (
                  <p role="status">Rechecking the current proof…</p>
                ) : activeOperation === 'sendPrinter' ? (
                  <p role="status">Sending the print request…</p>
                ) : null}
                {editable && luluSelectionBlock && <p>{luluSelectionBlock}</p>}
                {view.cancellationRequestedAt && !view.cancellation && (
                  <p className="alert alert-warning">
                    The purchaser requested cancellation on{' '}
                    {new Date(view.cancellationRequestedAt).toLocaleString()}. Dispatch is paused.
                  </p>
                )}
                {view.cancellation && (
                  <div className="space-y-1 rounded-box bg-base-200 p-3 wrap-anywhere">
                    <p>
                      Canceled by {view.cancellation.actor} on{' '}
                      {new Date(view.cancellation.at).toLocaleString()}
                    </p>
                    <p>{view.cancellation.reason}</p>
                    {view.cancellation.creditsReturned > 0 && (
                      <p>{view.cancellation.creditsReturned} legacy credits returned.</p>
                    )}
                    {view.cancellation.walletCentsReturned > 0 && (
                      <p>
                        €{(view.cancellation.walletCentsReturned / 100).toFixed(2)} returned to
                        wallet.
                      </p>
                    )}
                    {Boolean(view.cancellationRefund?.externalCentsReturned) && (
                      <p>
                        €{((view.cancellationRefund?.externalCentsReturned ?? 0) / 100).toFixed(2)}{' '}
                        refunded to the original payment method.
                      </p>
                    )}
                    {view.cancellationRefund?.externalStatus === 'pending' && (
                      <p>The payment provider refund is pending.</p>
                    )}
                    {view.cancellationRefund?.externalStatus === 'review' && (
                      <p>Review the outstanding refund in Direct payments.</p>
                    )}
                    {!view.cancellation.notifyPurchaser && <p>No customer charge to refund.</p>}
                  </div>
                )}
                {view.reviewIssues
                  ?.filter((issue) => !issue.resolvedAt)
                  .map((issue) => (
                    <div key={issue.id} className="space-y-3 rounded-lg bg-warning/15 p-4">
                      <p className="whitespace-pre-wrap">
                        <strong>
                          {issue.urgency === 'urgent_review'
                            ? 'Contact the printer promptly'
                            : 'Review purchaser feedback'}
                        </strong>
                        {' · Proof '}
                        {issue.proofVersion}
                        {' · '}
                        {formatAdminDateTime(issue.reportedAt)}
                        <br />
                        {issue.reason}
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => void run('resolveProofIssue', { issueId: issue.id })}
                      >
                        Mark feedback reviewed
                      </button>
                      <p className="text-xs">
                        Acknowledges this report only. The order and proof approval stay unchanged.
                      </p>
                    </div>
                  ))}
                {view.review && !skipInboxCheck && (
                  <p>
                    Customer proof review ·{' '}
                    {
                      {
                        awaiting_response: 'Waiting for the purchaser',
                        approved: 'Approved by the purchaser',
                        window_ended: 'Review window ended',
                        objection: 'Problem reported',
                        staff_review: 'Staff review required',
                      }[view.review.status]
                    }
                    {view.review.deadline &&
                      ` · Deadline ${formatAdminDateTime(view.review.deadline)}`}
                  </p>
                )}
                {needsFreshReview && (
                  <p>Revise the proof to start a purchaser review period before release.</p>
                )}
                {view.proof && (
                  <ProofLayout
                    key={`${ticketId}:${view.proofVersion}:${view.proof.proofIdentity}`}
                    proof={view.proof}
                    proofVersion={view.proofVersion}
                    editable={editable && !onHold}
                    busy={busy}
                    run={run}
                  />
                )}
                {editable && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {(!view.squareEdition || needsFreshReview) &&
                        (!fasterDelivery || view.provider === 'lulu') && (
                          <div className="space-y-1">
                            <button
                              type="button"
                              className={
                                needsFreshReview ||
                                (onHold &&
                                  !pendingFeedback &&
                                  view.reviewIssues?.some(
                                    (issue) => issue.proofVersion === view.proofVersion,
                                  ))
                                  ? 'btn btn-primary btn-sm'
                                  : 'btn btn-sm'
                              }
                              disabled={busy}
                              aria-describedby="revise-proof-description"
                              onClick={() =>
                                void run('revise', { proofVersion: view.proofVersion })
                              }
                            >
                              Revise proof
                            </button>
                            <p id="revise-proof-description" className="text-sm">
                              Creates a new proof version.
                            </p>
                          </div>
                        )}
                      {mayPrepare && (
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={
                            busy || (view.provider === 'lulu' && Boolean(luluSelectionBlock))
                          }
                          onClick={() => void run('prepare', { runImmediately: true })}
                        >
                          {view.provider === 'lulu' ? 'Prepare proof and quote' : 'Prepare proof'}
                        </button>
                      )}
                    </div>
                    {onHold ? (
                      <div className="space-y-2">
                        <p>
                          Resolve the hold reason, then clear the hold to resume preparation or
                          review.
                        </p>
                        <button
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                'Clear this hold and resume preparation or review? This does not record purchaser approval.',
                              )
                            )
                              void run('clear');
                          }}
                        >
                          Clear hold
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <input
                          className="input input-bordered input-sm"
                          aria-label="Reason for hold"
                          placeholder="Reason for hold"
                          maxLength={500}
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                        />
                        <button
                          className="btn btn-sm"
                          disabled={busy || !reason.trim()}
                          onClick={() => void run('hold', { reason: reason.trim() })}
                        >
                          Put on hold
                        </button>
                      </div>
                    )}
                  </>
                )}
                {view.squareEdition && !view.proofOnly && view.status === 'held' && editable && (
                  <form
                    key={view.squareEdition.revision}
                    className="space-y-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void run('correctSquareEdition', {
                        expectedRevision: view.squareEdition?.revision,
                        correctedRevision: correctedRevision.trim(),
                        reason: correctionReason.trim(),
                      });
                    }}
                  >
                    <h4 className="font-semibold">Bind published correction</h4>
                    <p>
                      The order stays on hold. Clearing it queues a replacement proof and quote.
                    </p>
                    <label className="block">
                      Published revision ID
                      <input
                        className="input input-bordered input-sm w-full"
                        required
                        value={correctedRevision}
                        onChange={(event) => setCorrectedRevision(event.target.value)}
                      />
                    </label>
                    <label className="block">
                      Reason for revision
                      <input
                        className="input input-bordered input-sm w-full"
                        required
                        maxLength={500}
                        value={correctionReason}
                        onChange={(event) => setCorrectionReason(event.target.value)}
                      />
                    </label>
                    <button
                      className="btn btn-sm"
                      type="submit"
                      disabled={busy || !correctedRevision.trim() || !correctionReason.trim()}
                    >
                      Bind corrected edition
                    </button>
                  </form>
                )}

                {canAssignPrinter && (
                  <details
                    open={
                      !onHold &&
                      (Boolean(ready || reviewPending) || status === 'preparing' || fasterDelivery)
                    }
                    className="space-y-3 border-t border-base-300 pt-3"
                  >
                    <summary className="cursor-pointer font-semibold">
                      Printer &amp; fulfillment
                    </summary>
                    {editable && (
                      <div className="flex flex-wrap gap-2">
                        {(!fasterDelivery || view.provider !== 'lulu') && (
                          <button
                            className="btn btn-sm"
                            disabled={busy || Boolean(luluSelectionBlock)}
                            onClick={() => void run('select', { provider: 'lulu' })}
                          >
                            {view.squareEdition ? 'Prepare for Lulu' : 'Select Lulu'}
                          </button>
                        )}
                        {!fasterDelivery && (
                          <button
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => void run('select', { provider: 'manual' })}
                          >
                            {view.squareEdition ? 'Prepare for manual printer' : 'Select manual'}
                          </button>
                        )}
                      </div>
                    )}
                    {canAssignPrinter && view.provider === 'manual' && !fasterDelivery && (
                      <ManualPrint
                        key={JSON.stringify([
                          view.proofVersion,
                          view.proof?.proofIdentity,
                          view.partner,
                          view.shippingAddress,
                        ])}
                        view={view}
                        ticketId={ticketId}
                        ready={Boolean(ready)}
                        reviewPending={Boolean(reviewPending)}
                        urgentReleaseAvailable={Boolean(urgentReleaseAvailable)}
                        busy={busy}
                        run={run}
                      />
                    )}
                  </details>
                )}
                {quote && (
                  <LuluShippingChoices
                    quote={quote}
                    busy={busy}
                    select={
                      canManageLuluShipping && !fasterDelivery
                        ? (shippingLevel) =>
                            void run('selectShipping', {
                              shippingLevel,
                              confirmationId: quote.confirmationId,
                              proofVersion: view.proofVersion,
                            })
                        : undefined
                    }
                    refresh={
                      canManageLuluShipping
                        ? () =>
                            void run('refreshShipping', {
                              confirmationId: quote.confirmationId,
                              proofVersion: view.proofVersion,
                            })
                        : undefined
                    }
                  />
                )}
                {view.provider === 'lulu' && view.vendor?.id && (
                  <div className="space-y-2 rounded-lg border border-base-300 p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">
                        Lulu order {view.vendor.id}: {view.vendor.status}
                      </span>
                      {view.vendor.environment && (
                        <span className="badge badge-outline badge-sm">
                          {view.vendor.environment}
                        </span>
                      )}
                      {view.vendor.orderId != null && (
                        <span className="text-xs text-base-content/70">
                          Order #{String(view.vendor.orderId)}
                        </span>
                      )}
                    </div>
                    {view.vendor.costs && (
                      <p className="text-xs text-base-content/70">
                        Actual Lulu cost: {view.vendor.costs.currency}{' '}
                        {view.vendor.costs.total ?? view.vendor.costs.amountExclTax ?? '—'}
                        {view.vendor.costs.amountExclTax &&
                          ` (excl. tax: ${view.vendor.costs.amountExclTax})`}
                        {quote ? ` · Quoted EUR ${quote.totalEur}` : ''}
                      </p>
                    )}
                    {needsSupplierFollowUp ? (
                      <div className="space-y-1">
                        <h4 className="font-semibold">
                          {isCanceled ? 'Cancellation follow-up' : 'Supplier failure follow-up'}
                        </h4>
                        <p>
                          Verify the supplier outcome and any payment or supplier credit in Lulu.
                          Record any customer refund or replacement separately in the{' '}
                          <a href="#ticket-comments" className="link">
                            ticket comments
                          </a>
                          .
                        </p>
                      </div>
                    ) : vendorStatusUpper === 'PAYMENT_FAILED' ||
                      (isUnpaid && orderState?.group === 'needs_attention') ? (
                      <p className="text-warning">
                        Check this existing job and its payment in the Lulu Developer Portal. If
                        Auto Pay failed, resolve the payment there. Refresh the order after taking
                        action.
                      </p>
                    ) : isUnpaid ? (
                      <p>Waiting for Lulu to process payment.</p>
                    ) : isProductionDelayed ? (
                      <p>Lulu is waiting to start production. Cancellation is still available.</p>
                    ) : null}
                    {trackingUrls.length > 0 ? (
                      <div className="flex flex-wrap gap-2 text-xs">
                        <span>Tracking:</span>
                        {trackingUrls.map((url, idx) => (
                          <a
                            key={url}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="link link-primary"
                          >
                            Shipment link {idx + 1}
                          </a>
                        ))}
                      </div>
                    ) : !isUnpaid && !needsSupplierFollowUp ? (
                      <p className="text-xs text-base-content/70">
                        Tracking is currently unavailable.
                      </p>
                    ) : null}
                    {view.vendor.lines?.map((line, index) => {
                      const carrier =
                        line.carrier_name ?? line.status?.messages?.carrier_name ?? line.carrier;
                      const trackingId = line.tracking_id ?? line.status?.messages?.tracking_id;
                      if (!carrier && !trackingId && !line.status?.name) return null;
                      return (
                        <p
                          key={line.id ?? line.external_id ?? index}
                          className="text-xs text-base-content/70"
                        >
                          Line {index + 1}: {line.status?.name ?? view.vendor?.status}
                          {carrier ? ` · ${carrier}` : ''}
                          {trackingId ? ` · #${trackingId}` : ''}
                        </p>
                      );
                    })}
                    {!closed &&
                      status === 'submitted' &&
                      view.vendor.cancelable &&
                      !needsSupplierFollowUp && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            className="input input-bordered input-xs"
                            aria-label="Cancellation reason"
                            placeholder="Reason to cancel Lulu job"
                            maxLength={500}
                            value={cancelReason}
                            onChange={(event) => setCancelReason(event.target.value)}
                          />
                          <button
                            type="button"
                            className="btn btn-error btn-xs"
                            disabled={busy || !cancelReason.trim()}
                            onClick={() => void run('cancel', { reason: cancelReason.trim() })}
                          >
                            Cancel Lulu job
                          </button>
                        </div>
                      )}
                  </div>
                )}
                {mayReconcileLulu && (
                  <div className="space-y-2">
                    {luluSubmissionUnconfirmed && (
                      <p>
                        Lulu submission is unconfirmed. Reconcile the order with Lulu before you
                        retry or arrange another shipment.
                      </p>
                    )}
                    <button
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() => void run('reconcile')}
                    >
                      {luluSubmissionUnconfirmed ? 'Reconcile with Lulu' : 'Refresh order'}
                    </button>
                  </div>
                )}
                {(status === 'manual_dispatching' || status === 'manual_uncertain') && (
                  <div className="space-y-2">
                    <p>
                      {status === 'manual_dispatching'
                        ? 'Waiting for the printer email outcome.'
                        : 'Printer email delivery is uncertain. Check the delivery record and confirm with the printer before retrying.'}
                    </p>
                    {reservationId && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => void run('verifyPrinter', { reservationId })}
                      >
                        Verify printer email
                      </button>
                    )}
                    {status === 'manual_uncertain' && !closed && reservationId && (
                      <div className="space-y-2">
                        <label className="flex gap-2">
                          <input
                            type="checkbox"
                            checked={verifiedNotSent}
                            onChange={(event) => setVerifiedNotSent(event.target.checked)}
                          />
                          I verified that this request was never sent to the printer.
                        </label>
                        {verifiedNotSent && (
                          <>
                            <label className="block">
                              Verification evidence
                              <textarea
                                className="textarea textarea-bordered w-full"
                                required
                                maxLength={500}
                                value={retryReason}
                                onChange={(event) => setRetryReason(event.target.value)}
                              />
                            </label>
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busy || !retryReason.trim()}
                              onClick={() =>
                                void run('retryPrinter', {
                                  reservationId,
                                  verifiedNotSent: true,
                                  reason: retryReason.trim(),
                                })
                              }
                            >
                              Return to manual release
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {status === 'manual_sent' && (
                  <p>
                    The proof was sent to the printer. Confirm production and delivery with the
                    printer and record the outcome in the{' '}
                    <a href="#ticket-comments" className="link">
                      ticket comments
                    </a>
                    .
                  </p>
                )}
                {editable && !onHold && status === 'manual_review' && !canReviewLayout && (
                  <p>
                    {view.proof?.qaPassed === false
                      ? view.squareEdition
                        ? view.proofOnly
                          ? 'Prepare a staff proof from the corrected published edition.'
                          : 'Put the order on hold and bind the corrected published edition to generate a new proof.'
                        : view.proof.canRecheckLayout
                          ? 'Recheck the current proof. If chapter text is still missing, correct the source and choose Revise proof.'
                          : 'Correct the source issue and choose Revise proof to generate new files.'
                      : 'Review the preparation issue, then prepare the proof again once it is resolved.'}
                  </p>
                )}
                {editable && !onHold && status === 'proof_ready' && !view.proof?.qaPassed && (
                  <p>Correct the print defects and prepare a new proof.</p>
                )}
                {editable &&
                  !onHold &&
                  status === 'proof_ready' &&
                  view.proof?.qaPassed &&
                  !view.proof.sentAt &&
                  !skipInboxCheck && (
                    <p>Confirm delivery of the current proof email before releasing this order.</p>
                  )}
                {ready && releaseBlock && releaseBlock !== luluSelectionBlock && (
                  <p>
                    {releaseBlock}{' '}
                    {quote && view.proof?.supplierValidated
                      ? fasterDelivery
                        ? quote.shippingLevel === 'GROUND'
                          ? 'Review the limit in Print settings.'
                          : 'Refresh the Lulu delivery quote before release.'
                        : 'Review the limit in Print settings or use the manual printer path.'
                      : 'Prepare a new proof and quote before release.'}
                  </p>
                )}
                {awaitingAutomaticRelease && (
                  <p>
                    {view.provider === 'lulu'
                      ? 'Lulu receives the proof after online approval or when the review period ends.'
                      : 'The assigned printer receives an email after online approval or when the review period ends.'}
                  </p>
                )}
                {ready &&
                  !awaitingAutomaticRelease &&
                  view.provider === 'lulu' &&
                  quote &&
                  !releaseBlock && (
                    <fieldset className="space-y-2" disabled={busy}>
                      <legend className="sr-only">Confirm Lulu submission</legend>
                      <label className="flex gap-2">
                        <input
                          type="checkbox"
                          checked={checkedInbox}
                          onChange={(event) => setCheckedInbox(event.target.checked)}
                        />
                        {view.proofOnly
                          ? 'I reviewed staff proof version'
                          : view.adminOrder
                            ? 'I reviewed admin proof version'
                            : 'I checked the inbox and reviewed proof version'}{' '}
                        {view.proofVersion}.
                      </label>
                      <label>
                        Confirm total EUR{' '}
                        <input
                          className="input input-bordered input-sm"
                          type="number"
                          step="0.01"
                          value={amount}
                          onChange={(event) => setAmount(event.target.value)}
                        />
                      </label>
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={busy || !checkedInbox || Number(amount) !== quote.totalEur}
                        onClick={() =>
                          void run('submit', {
                            confirmationId: quote.confirmationId,
                            checkedInbox: true,
                            confirmedTotalEur: Number(amount),
                            proofVersion: view.proofVersion,
                          })
                        }
                      >
                        {view.proofOnly
                          ? 'Submit one proof to Lulu'
                          : view.squareEdition
                            ? 'Release square order to Lulu'
                            : 'Submit to Lulu'}
                      </button>
                    </fieldset>
                  )}
              </section>
            </>
          )}
          <Activity
            view={view}
            ticketCreatedAt={ticketCreatedAt}
            comments={comments}
            composer={composer}
          />
        </div>
        <aside className="min-w-0 space-y-4">
          <div className="rounded-box bg-base-100 p-5 space-y-4 divide-y divide-base-300">
            <section className="pb-4">
              <h2 className="font-semibold mb-1">Customer</h2>
              {customer?.id ? (
                <Link className="link link-primary" href={'/users/' + customer.id}>
                  {customer.name || 'View account'}
                </Link>
              ) : (
                customer?.name
              )}
              {customer?.email && customer.email !== view?.purchaserEmail && (
                <p>{customer.email}</p>
              )}
              {customer?.phone && customer.phone !== view?.shippingAddress.phone_number && (
                <p>{customer.phone}</p>
              )}
            </section>
            {view && (
              <>
                <div className="space-y-1 pb-4">
                  <h3 className="font-semibold">Shipping address for this order</h3>
                  {view.purchaserEmail && (
                    <p className="text-sm">Purchaser and proof recipient: {view.purchaserEmail}</p>
                  )}
                  <address className="not-italic text-sm">
                    {view.shippingAddress.name !== customer?.name && (
                      <div>Recipient: {view.shippingAddress.name}</div>
                    )}
                    <div>{view.shippingAddress.street1}</div>
                    {view.shippingAddress.street2 && <div>{view.shippingAddress.street2}</div>}
                    <div>
                      {[
                        view.shippingAddress.postcode,
                        view.shippingAddress.city,
                        view.shippingAddress.state_code,
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    </div>
                    <div>{view.shippingAddress.country_code}</div>
                    {view.shippingAddress.phone_number && (
                      <div>{view.shippingAddress.phone_number}</div>
                    )}
                    {view.shippingAddress.email !== view.purchaserEmail &&
                      view.shippingAddress.email !== customer?.email && (
                        <div>{view.shippingAddress.email}</div>
                      )}
                  </address>
                </div>
                {view.holdReason && editable && (
                  <details
                    className="pb-4 overflow-x-auto [&_input]:min-w-0 [&_select]:min-w-0"
                    open={Boolean(view.addressReview)}
                  >
                    <summary className="cursor-pointer link">Edit address</summary>
                    <ShippingCorrection
                      key={`${view.proofVersion}-${view.shippingAddress.street1}`}
                      address={view.shippingAddress}
                      provider={view.provider === 'lulu' ? 'lulu' : 'manual'}
                      suggested={view.addressReview?.suggested}
                      taxIdPresent={view.taxIdPresent}
                      busy={busy}
                      proofOnly={view.proofOnly}
                      submit={(shippingAddress) =>
                        void run('correctShipping', {
                          customerConfirmed: true,
                          expectedProofVersion: view.proofVersion,
                          shippingAddress,
                        })
                      }
                    />
                  </details>
                )}

                {view.payment && (
                  <details className="pb-4">
                    <summary className="cursor-pointer font-medium">
                      Order total {eur(view.payment.priceCents)}
                    </summary>
                    <p>
                      Balance {eur(view.payment.walletCents)} &middot; Stripe{' '}
                      {eur(view.payment.stripeCents)}
                    </p>
                  </details>
                )}
                <p>
                  Printer{' '}
                  {view.provider === 'lulu' ? 'Lulu' : (view.partner?.name ?? 'To be assigned')}
                  {view.proofOnly
                    ? ' · Staff proof'
                    : view.adminOrder
                      ? ' · Admin print order'
                      : ''}
                </p>
              </>
            )}
          </div>
          {view ? (
            <OrderDetails view={view} ticketStatus={ticketStatus}>
              {details}
            </OrderDetails>
          ) : (
            details
          )}
          {view?.canCancelBeforeDispatch && (
            <div className="mt-4">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-expanded={cancelExpandedFor === ticketId}
                aria-controls={cancelFormId}
                onClick={() =>
                  setCancelExpandedFor(cancelExpandedFor === ticketId ? null : ticketId)
                }
              >
                Cancel before printing
              </button>
              <form
                id={cancelFormId}
                hidden={cancelExpandedFor !== ticketId}
                className="space-y-2 rounded-box border border-error/40 p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (cancelExpandedFor !== ticketId) return;
                  void run('cancelBeforeDispatch', { reason: cancelReason.trim() });
                }}
              >
                <p>This permanently stops fulfillment and starts any refund due.</p>
                <label className="form-control">
                  <span className="label-text">Cancellation reason</span>
                  <textarea
                    className="textarea textarea-bordered w-full"
                    maxLength={500}
                    required
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                  />
                </label>
                <button
                  type="submit"
                  className="btn btn-error btn-sm"
                  disabled={busy || !cancelReason.trim()}
                >
                  Cancel order before printing
                </button>
              </form>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function ShippingCorrection({
  address,
  provider,
  suggested,
  taxIdPresent,
  busy,
  proofOnly,
  submit,
}: {
  address: ShippingAddress;
  provider: 'manual' | 'lulu';
  suggested?: NonNullable<PrintView['addressReview']>['suggested'];
  taxIdPresent: boolean;
  busy: boolean;
  proofOnly?: boolean;
  submit: (address: AdminLuluShippingDefaults) => void;
}) {
  const [form, setForm] = useState<AdminLuluShippingDefaults>(address);
  const [confirmed, setConfirmed] = useState(false);
  const fields = {
    country_code: 'Country',
    street1: 'Street',
    street2: 'Address line 2',
    city: 'City',
    postcode: 'Postal code',
    state_code: 'State or region',
  };
  const keepTaxId =
    taxIdPresent &&
    form.country_code === address.country_code &&
    form.name?.trim() === address.name.trim();
  function edit(next: AdminLuluShippingDefaults) {
    setForm(next);
    setConfirmed(false);
  }
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (confirmed)
          submit({ ...form, recipient_tax_id: form.recipient_tax_id?.trim() || undefined });
      }}
    >
      <h4 className="font-semibold">Correct shipping address</h4>
      {suggested &&
        (Object.keys(suggested).length ? (
          <div className="space-y-2">
            <table className="table table-sm">
              <caption className="text-left">Lulu address check</caption>
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Entered</th>
                  <th>Suggested</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(fields) as Array<keyof typeof fields>).map((key) => {
                  const label = fields[key];
                  const value = suggested[key];
                  if (value === undefined) return null;
                  return (
                    <tr key={key}>
                      <th scope="row">{label}</th>
                      <td>{address[key] || '—'}</td>
                      <td>{value || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <button
              className="btn btn-sm"
              type="button"
              disabled={busy}
              onClick={() => {
                edit({
                  ...form,
                  ...(suggested.country_code && suggested.country_code !== form.country_code
                    ? { state_code: '', recipient_tax_id: '' }
                    : {}),
                  ...suggested,
                });
              }}
            >
              Use suggested fields
            </button>
          </div>
        ) : (
          <p role="status">
            Lulu could not verify this address. Confirm the missing or incorrect details with the
            recipient.
          </p>
        ))}
      <p>
        Enter the confirmed {proofOnly ? 'staff' : 'customer'} address. Saving keeps the order on
        hold and requires a new proof.
      </p>
      <AdminPrintAddressFields
        shipping={form}
        onChange={edit}
        provider={provider}
        taxIdOnFile={keepTaxId}
      />
      <label className="flex gap-2">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        {proofOnly
          ? 'I confirmed the staff shipping address.'
          : 'The customer confirmed this address.'}
      </label>
      <button type="submit" className="btn btn-sm" disabled={busy || !confirmed}>
        Save customer-confirmed address
      </button>
    </form>
  );
}
