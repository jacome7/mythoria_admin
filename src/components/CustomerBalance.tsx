'use client';

import { useEffect, useRef, useState } from 'react';

type Customer = { authorId: string; displayName: string | null; email: string; eligible: boolean };

export type WalletOverview = {
  customer: Customer | null;
  wallet: { balanceCents: number } | null;
  ledger: { at: string; kind: string; amountCents: number; orderId?: string }[];
};

export const eur = (cents: number) =>
  new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(cents / 100);

class PaymentCommandError extends Error {
  constructor(
    message: string,
    readonly rejected: boolean,
  ) {
    super(message);
  }
}

export async function paymentCommand(data: object, signal?: AbortSignal) {
  const response = await fetch('/api/admin/direct-payments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
    signal,
  });
  const body = await response.json();
  if (!response.ok) {
    throw new PaymentCommandError(
      body.error ?? 'Payment operation unavailable.',
      body.rejected === true,
    );
  }
  return body;
}

export function parseGrantCents(amount: string) {
  const match = /^(\d{1,4})(?:[.,](\d{1,2}))?$/.exec(amount.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return cents > 0 && cents <= 100000 ? cents : null;
}

type GrantRequest = { authorId: string; requestKey: string; amountCents: number; reason: string };

const reasons = [
  'Customer compensation',
  'Promotional offer',
  'Goodwill gesture',
  'Manual correction',
  'Other',
];

function readPending(key: string): GrantRequest | null {
  const saved = sessionStorage.getItem(key);
  return saved ? (JSON.parse(saved) as GrantRequest) : null;
}

export function CustomerBalance({
  overview,
  refresh,
  disabled = false,
}: {
  overview: WalletOverview;
  refresh: () => Promise<void>;
  disabled?: boolean;
}) {
  const { customer, wallet } = overview;
  if (!customer || !wallet) return <p>Customer balance unavailable.</p>;
  return (
    <VerifiedCustomerBalance
      key={customer.authorId}
      customer={customer}
      overview={overview}
      balance={wallet.balanceCents}
      refresh={refresh}
      disabled={disabled}
    />
  );
}

function VerifiedCustomerBalance({
  customer,
  overview,
  balance,
  refresh,
  disabled,
}: {
  customer: Customer;
  overview: WalletOverview;
  balance: number;
  refresh: () => Promise<void>;
  disabled: boolean;
}) {
  const { authorId } = customer;
  const storageKey = 'mythoria:pending-admin-grant:' + authorId;
  const dialog = useRef<HTMLDialogElement>(null);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState(reasons[0]);
  const [notes, setNotes] = useState('');
  const [notice, setNotice] = useState('');
  const [stale, setStale] = useState(false);
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState<GrantRequest | null>(null);
  const cents = parseGrantCents(amount);
  const memo = reason + (notes.trim() ? ' · ' + notes.trim() : '');
  const valid = cents !== null && (reason !== 'Other' || notes.trim().length >= 5);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      try {
        setPending(readPending(storageKey));
      } catch {
        setFailure('Grant recovery is unavailable in this browser session.');
      }
    });
    return () => {
      active = false;
    };
  }, [storageKey]);

  function clearPending(request: GrantRequest) {
    if (readPending(storageKey)?.requestKey === request.requestKey)
      sessionStorage.removeItem(storageKey);
    setPending(null);
  }

  async function submit() {
    if (sending.current || disabled || (!pending && (!valid || !customer.eligible || stale)))
      return;
    sending.current = true;
    setBusy(true);
    setNotice('');
    setFailure('');
    let request: GrantRequest | null = null;
    let confirmedAbsent = false;
    try {
      const previous = readPending(storageKey);
      request = previous ?? {
        authorId,
        requestKey: crypto.randomUUID(),
        amountCents: cents!,
        reason: memo,
      };
      if (request.authorId !== authorId)
        throw new Error('Pending grant belongs to a different customer.');
      if (!previous) sessionStorage.setItem(storageKey, JSON.stringify(request));
      setPending(request);

      let notification: string | undefined;
      if (previous) {
        const status = await paymentCommand({
          operation: 'grantStatus',
          authorId,
          requestKey: request.requestKey,
          notifyAmountCents: request.amountCents,
        });
        if (status.applied === false) {
          confirmedAbsent = true;
        } else if (status.applied !== true) {
          throw new Error('The saved request could not be verified.');
        } else if (status.amountCents !== request.amountCents) {
          clearPending(request);
          setFailure(
            'The posted grant amount differs from this request. Review the audit before adding balance.',
          );
          setStale(true);
          return;
        } else {
          notification = status.notification;
        }
      } else {
        confirmedAbsent = true;
      }

      if (confirmedAbsent) {
        const result = await paymentCommand({ operation: 'grant', ...request });
        if (result.ok !== true || result.amountCents !== request.amountCents) {
          throw new Error('No matching confirmation received.');
        }
        notification = result.notification;
      }

      clearPending(request);
      dialog.current?.close();
      const email =
        notification === 'sent' ? ' Customer email sent.' : ' Email delivery is unconfirmed.';
      const message = eur(request.amountCents) + ' added.' + email;
      setNotice(message);
      try {
        await refresh();
      } catch {
        setStale(true);
        setNotice(message + ' Refresh to view the latest balance.');
      }
    } catch (error) {
      if (request && confirmedAbsent && error instanceof PaymentCommandError && error.rejected) {
        clearPending(request);
        setFailure(error.message);
      } else if (request) {
        setFailure(
          'Grant outcome unconfirmed. Verify or retry the saved request. Request ' +
            request.requestKey,
        );
      } else {
        setFailure('A recoverable grant could not be prepared in this browser session.');
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 min-w-0">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          Available balance<div className="text-2xl font-bold tabular-nums">{eur(balance)}</div>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || disabled || (!pending && (!customer.eligible || stale))}
          onClick={() => {
            if (!pending) {
              setAmount('');
              setReason(reasons[0]);
              setNotes('');
              setFailure('');
            }
            dialog.current?.showModal();
          }}
        >
          {pending ? 'Review pending grant' : 'Add balance'}
        </button>
      </div>
      {!customer.eligible && <p>This account cannot receive balance grants.</p>}
      {notice && <p role="status">{notice}</p>}
      {failure && <p role="alert">{failure}</p>}
      <details>
        <summary className="cursor-pointer link">Balance history</summary>
        <div className="max-h-72 overflow-auto">
          {!overview.ledger.length && <p>No balance movements yet.</p>}
          {overview.ledger.length === 100 && <p>Latest 100 movements</p>}
          {overview.ledger.map((entry, index) => (
            <div key={index} className="flex justify-between gap-2 py-2 border-b border-base-300">
              <div className="min-w-0">
                <span className="capitalize">{entry.kind.replace(/_/g, ' ')}</span>
                <div className="text-xs">{new Date(entry.at).toLocaleString()}</div>
                {entry.orderId && <div className="text-xs break-all">{entry.orderId}</div>}
              </div>
              <strong className="tabular-nums">
                {entry.amountCents > 0 ? '+' : ''}
                {eur(entry.amountCents)}
              </strong>
            </div>
          ))}
        </div>
      </details>
      <dialog
        ref={dialog}
        className="modal"
        aria-label="Add balance"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <form
          className="modal-box space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <h3 className="text-xl font-bold">{pending ? 'Pending balance grant' : 'Add balance'}</h3>
          <div className="break-all">
            <p>{customer.displayName || customer.email}</p>
            {customer.displayName && <p>{customer.email}</p>}
            <p className="text-xs">{authorId}</p>
          </div>
          <p>
            Current balance <strong>{eur(balance)}</strong>
          </p>
          {pending ? (
            <div className="space-y-2">
              <p>
                Requested amount <strong>{eur(pending.amountCents)}</strong>
              </p>
              <p>{pending.reason}</p>
              <p className="text-xs break-all">{pending.requestKey}</p>
            </div>
          ) : (
            <>
              <fieldset disabled={busy} className="space-y-3">
                <label className="block">
                  Amount in euros
                  <input
                    required
                    inputMode="decimal"
                    className="input w-full"
                    placeholder="0.00"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                  />
                </label>
                {amount && !cents && (
                  <p role="alert">Enter €0.01 to €1,000.00 with up to two decimal places.</p>
                )}
                <label className="block">
                  Reason
                  <select
                    className="select w-full"
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  >
                    {reasons.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  Internal notes {reason === 'Other' ? '(at least 5 characters)' : '(optional)'}
                  <textarea
                    className="textarea w-full"
                    maxLength={350}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                  />
                </label>
              </fieldset>
              <p>
                Projected balance <strong>{cents ? eur(balance + cents) : '—'}</strong>
              </p>
              <p className="text-sm">
                The customer email includes the amount added. Card refunds are available on matching
                orders in Direct payments.
              </p>
            </>
          )}
          {failure && (
            <p role="alert" className="break-words">
              {failure}
            </p>
          )}
          <div className="modal-action flex-wrap gap-2">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              {pending ? 'Close' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || disabled || (!pending && (!valid || stale))}
            >
              {busy
                ? 'Checking…'
                : pending
                  ? 'Verify and recover grant'
                  : cents
                    ? 'Add ' + eur(cents)
                    : 'Add balance'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

export function UserWallet({ authorId }: { authorId: string }) {
  const [overview, setOverview] = useState<WalletOverview>();
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    paymentCommand({ operation: 'overview', authorId }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setOverview(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [authorId, version]);
  if (failed)
    return (
      <p role="alert">
        Balance unavailable.{' '}
        <button
          className="link"
          onClick={() => {
            setFailed(false);
            setVersion((value) => value + 1);
          }}
        >
          Try again
        </button>
      </p>
    );
  if (!overview) return <p role="status">Loading balance…</p>;
  return (
    <CustomerBalance
      overview={overview}
      refresh={async () => {
        setOverview(await paymentCommand({ operation: 'overview', authorId }));
      }}
    />
  );
}
