import { FaBolt } from 'react-icons/fa';
import type { PrintPurchase } from '@/services/ticket-print-purchases';
import { eur } from './CustomerBalance';

export function FasterDeliveryBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-3 py-1 text-xs font-bold text-orange-950 ring-1 ring-inset ring-orange-400">
      <FaBolt aria-hidden="true" /> Faster delivery
    </span>
  );
}

export function TicketPrice({
  purchase,
  compact = false,
}: {
  purchase: PrintPurchase;
  compact?: boolean;
}) {
  const { payment, credits } = purchase;
  if (!payment)
    return credits ? (
      <span className="text-sm font-semibold">
        Paid · {credits} legacy {credits === 1 ? 'credit' : 'credits'}
      </span>
    ) : null;
  const { items, total, stripe, wallet, refunded } = payment;
  const heading = <span className="font-semibold tabular-nums">Customer paid {eur(total)}</span>;
  const lines = (
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums [&_dd]:text-right">
      {items ? (
        <>
          <dt>
            First copy ·{' '}
            {items.format === 'square'
              ? 'Square hardcover'
              : items.format === 'hardcover'
                ? 'Hardcover'
                : 'Paperback'}
            {items.format !== 'square' && (
              <span className="block text-xs text-base-content/70">
                {items.chapters} chapters · First 4 included
              </span>
            )}
          </dt>
          <dd>{eur(items.first)}</dd>
          {items.extraCopies > 0 && (
            <>
              <dt>
                Additional copies · {items.extraCopies} × {eur(items.additional)}
              </dt>
              <dd>{eur(items.extraCopies * items.additional)}</dd>
            </>
          )}
          {items.extraChapters > 0 && (
            <>
              <dt>
                Extra chapters · {items.extraChapters} × {eur(100)}
                {items.copies > 1 && ` × ${items.copies} copies`}
              </dt>
              <dd>{eur(items.chapterCost)}</dd>
            </>
          )}
          <dt>{purchase.faster ? 'Faster delivery' : 'Normal delivery'}</dt>
          <dd>{items.delivery ? eur(items.delivery) : 'Included'}</dd>
        </>
      ) : (
        <dt className="col-span-2 text-base-content/70">Itemization unavailable</dt>
      )}
      {stripe > 0 && (
        <>
          <dt className="border-t border-base-300 pt-1">Stripe</dt>
          <dd className="border-t border-base-300 pt-1">{eur(stripe)}</dd>
        </>
      )}
      {wallet > 0 && (
        <>
          <dt>Wallet</dt>
          <dd>{eur(wallet)}</dd>
        </>
      )}
      {!!refunded && (
        <>
          <dt>Stripe refund</dt>
          <dd>−{eur(refunded)}</dd>
        </>
      )}
    </dl>
  );
  return compact ? (
    <details className="text-sm" onClick={(event) => event.stopPropagation()}>
      <summary className="cursor-pointer hover:underline">
        {heading}
        {!!refunded && ' · Refund'}
      </summary>
      <div className="mt-2 whitespace-normal">{lines}</div>
    </details>
  ) : (
    <section
      aria-label="Customer payment"
      className="max-w-md rounded-xl border border-base-300 bg-base-100 p-4 shadow-sm"
    >
      <h2 className="mb-2 text-base">{heading}</h2>
      {lines}
    </section>
  );
}
