'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useAdminAuth } from '@/lib/hooks/useAdminAuth';
import {
  CustomerBalance,
  eur,
  paymentCommand as command,
  type WalletOverview,
} from '@/components/CustomerBalance';

type Order = {
  id: string;
  authorId: string;
  product: string;
  status: string;
  priceCents: number;
  walletCents: number;
  stripeCents: number;
  refundedCents: number;
  pendingRefundCents?: number;
  refundableCents?: number;
  walletReturnedCents?: number;
  aiEur?: number;
  luluEur?: string | null;
  stripeFeeCents?: number | null;
  createdAt: string;
};
type Overview = WalletOverview & {
  orders: Order[];
  prices: Record<string, number>;
  print: Record<string, { firstCopy: number; extraCopy: number }>;
  ground: number;
  extraChapter: number;
};
export default function DirectPayments() {
  useAdminAuth();
  const [authorId, setAuthor] = useState('');
  const [data, setData] = useState<Overview>();
  const [ticketId, setTicketId] = useState<string>();
  const lookup = useRef<AbortController | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{
    operation: 'refund';
    orderId?: string;

    requestKey: string;
    max: number;
  }>();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const load = useCallback(async (id: string, mutationOutcome?: string) => {
    lookup.current?.abort();
    const controller = new AbortController();
    lookup.current = controller;
    setBusy(true);
    setAuthor(id);
    try {
      const result = await command(
        { operation: 'overview', authorId: id || undefined },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setData(result);
      setNotice(mutationOutcome ?? '');
    } catch (e) {
      if (controller.signal.aborted) return;
      setData(undefined);
      setNotice(
        mutationOutcome === undefined
          ? (e as Error).message
          : `${mutationOutcome}. Could not refresh the overview. Use Look up to refresh it.`,
      );
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    void Promise.resolve().then(() => setTicketId(params.get('ticketId') ?? undefined));
    void load(params.get('authorId') ?? '');
    return () => lookup.current?.abort();
  }, [load]);
  const cents = Math.round(Number(amount) * 100);
  return (
    <main className="container mx-auto max-w-6xl p-6 space-y-5">
      <a href="/revenue" className="link">
        Revenue
      </a>
      <h1 className="text-3xl font-bold">Direct payments</h1>
      {ticketId && (
        <p>
          Reconciliation for ticket {ticketId}. Match the actual receipt to its payment record
          before taking a financial action.
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load(authorId.trim());
        }}
        className="flex flex-wrap gap-2"
      >
        <input
          className="input w-96"
          disabled={busy}
          aria-label="Author UUID"
          placeholder="Author UUID, or leave empty for all orders"
          value={authorId}
          onChange={(e) => {
            setAuthor(e.target.value);
            setData(undefined);
            setPending(undefined);
          }}
        />
        <button className="btn btn-primary" disabled={busy}>
          Look up
        </button>
      </form>
      {notice && <p role="status">{notice}</p>}
      {data && (
        <>
          <details>
            <summary>Current prices including VAT</summary>
            {Object.entries(data.prices).map(([k, v]) => (
              <p key={k}>
                {k} · {eur(v)}
              </p>
            ))}
            {Object.entries(data.print).map(([k, v]) => (
              <p key={k}>
                {k} · {eur(v.firstCopy)} · Additional copy {eur(v.extraCopy)}
              </p>
            ))}
            <p>
              Ground {eur(data.ground)} per order · Extra A5 chapter {eur(data.extraChapter)} per
              copy
            </p>
          </details>
          {data.customer && data.customer.authorId === authorId && (
            <CustomerBalance
              overview={data}
              disabled={busy || !!pending}
              refresh={async () => {
                const selection = lookup.current;
                const updated = await command({ operation: 'overview', authorId });
                if (lookup.current === selection && !selection?.signal.aborted) setData(updated);
              }}
            />
          )}
          {!!authorId && !busy && !data.customer && <p>No customer found for this author ID.</p>}
          {pending && (
            <form
              className="card bg-base-200 p-4 gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const { max, ...input } = pending;
                if (cents > max || cents <= 0) {
                  setBusy(false);
                  return;
                }
                try {
                  const response = await command({ ...input, amountCents: cents, reason });
                  setPending(undefined);
                  const outcome = response.status ?? 'Recorded';
                  setNotice(outcome);
                  await load(authorId, outcome);
                } catch (e) {
                  setNotice((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <strong>Refund to the original payment method · {pending.orderId}</strong>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={pending.max / 100}
                aria-label="Amount in euros"
                className="input"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <input
                className="input w-full"
                required
                minLength={5}
                maxLength={400}
                placeholder="Reason and support ticket"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <button className="btn btn-primary" disabled={busy}>
                Confirm {eur(cents)}
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => setPending(undefined)}
              >
                Cancel
              </button>
            </form>
          )}
          <h2 className="font-bold">Latest 100 orders</h2>
          <p>
            AI estimates cover matched runs only. Lulu excludes deductible tax. A dash means no
            matched cost yet. Edit packs fund operations across multiple books.
          </p>
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  {[
                    'Order',
                    'Product',
                    'Status',
                    'Total',
                    'Balance',
                    'Stripe',
                    'Refunded',
                    'Refund pending',
                    'Refund available',
                    'Returned to balance',
                    'AI estimate',
                    'Lulu',
                    'Stripe fee',
                    '',
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.orders.map((o) => {
                  const max = o.refundableCents ?? 0;
                  return (
                    <tr key={o.id}>
                      <td>
                        {o.id}
                        <br />
                        <button
                          disabled={busy}
                          className="link"
                          onClick={() => {
                            setPending(undefined);
                            void load(o.authorId);
                          }}
                        >
                          {o.authorId}
                        </button>
                      </td>
                      <td>{o.product}</td>
                      <td>{o.status}</td>
                      <td>{eur(o.priceCents)}</td>
                      <td>{eur(o.walletCents)}</td>
                      <td>{eur(o.stripeCents)}</td>
                      <td>{eur(o.refundedCents)}</td>
                      <td>{o.pendingRefundCents == null ? '—' : eur(o.pendingRefundCents)}</td>
                      <td>{o.refundableCents == null ? '—' : eur(o.refundableCents)}</td>
                      <td>{o.walletReturnedCents == null ? '—' : eur(o.walletReturnedCents)}</td>
                      <td>{o.aiEur == null ? '—' : eur(o.aiEur * 100)}</td>
                      <td>{o.luluEur == null ? '—' : eur(Number(o.luluEur) * 100)}</td>
                      <td>{o.stripeFeeCents == null ? '—' : eur(o.stripeFeeCents)}</td>
                      <td>
                        {max > 0 && (
                          <button
                            disabled={busy}
                            className="btn btn-sm"
                            onClick={() => {
                              setAmount((max / 100).toFixed(2));
                              setReason('');
                              setPending({
                                operation: 'refund',
                                orderId: o.id,
                                requestKey: crypto.randomUUID(),
                                max,
                              });
                              window.scrollTo(0, 0);
                            }}
                          >
                            Refund
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
