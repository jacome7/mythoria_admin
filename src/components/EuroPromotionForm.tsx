'use client';

import { useState } from 'react';
import { parseGrantCents } from '@/components/CustomerBalance';

export type EuroPromotionSettings = {
  code: string;
  amountCents: number | null;
  maxGlobalRedemptions: number | null;
  maxRedemptionsPerUser: number;
  validFrom: string | null;
  validUntil: string | null;
  updatedAt: string;
  promotionCodeId: string;
};

function dateInput(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export async function saveEuroPromotion(input: object) {
  const response = await fetch('/api/admin/promotion-codes/euro', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Promotion could not be saved.');
  return result.promotionCode as EuroPromotionSettings;
}

export function EuroPromotionForm({
  existing,
  onSaved,
  onCancel,
}: {
  existing?: EuroPromotionSettings;
  onSaved: (saved: EuroPromotionSettings) => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      className="card bg-base-200 p-5 space-y-4 max-w-xl"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const fields = new FormData(event.currentTarget);
        const amountCents = parseGrantCents(String(fields.get('amount') ?? ''));
        if (amountCents === null) {
          setError('Enter an amount between €0.01 and €1,000.00.');
          return;
        }
        const date = (key: string) => {
          const value = fields.get(key);
          return value ? new Date(String(value)).toISOString() : null;
        };
        const max = fields.get('global');
        const terms = {
          amountCents,
          maxGlobalRedemptions: max ? Number(max) : null,
          maxRedemptionsPerUser: Number(fields.get('personal')),
          validFrom: date('start'),
          validUntil: date('end'),
          reason: String(fields.get('reason') ?? ''),
        };
        setBusy(true);
        setError('');
        try {
          onSaved(
            await saveEuroPromotion(
              existing
                ? {
                    operation: 'edit',
                    id: existing.promotionCodeId,
                    updatedAt: existing.updatedAt,
                    ...terms,
                  }
                : { operation: 'create', code: String(fields.get('code')), ...terms },
            ),
          );
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Promotion could not be saved.');
        } finally {
          setBusy(false);
        }
      }}
    >
      {!existing && (
        <label className="form-control block">
          Code
          <input
            name="code"
            className="input w-full"
            required
            minLength={2}
            maxLength={64}
            pattern="[A-Za-z0-9][A-Za-z0-9_\-]+"
          />
        </label>
      )}
      <label className="form-control block">
        Amount per redemption in euros
        <input
          name="amount"
          className="input w-full"
          required
          inputMode="decimal"
          defaultValue={
            existing?.amountCents == null ? '' : (existing.amountCents / 100).toFixed(2)
          }
        />
      </label>
      <label className="form-control block">
        Limit per customer
        <input
          name="personal"
          type="number"
          step={1}
          min={1}
          max={1000000}
          className="input w-full"
          required
          defaultValue={existing?.maxRedemptionsPerUser ?? 1}
        />
      </label>
      <label className="form-control block">
        Total limit (leave blank for unlimited)
        <input
          name="global"
          type="number"
          step={1}
          min={1}
          max={1000000}
          className="input w-full"
          defaultValue={existing?.maxGlobalRedemptions ?? ''}
        />
      </label>
      <label className="form-control block">
        Start in your local time (optional)
        <input
          name="start"
          type="datetime-local"
          className="input w-full"
          defaultValue={dateInput(existing?.validFrom)}
        />
      </label>
      <label className="form-control block">
        End in your local time (optional)
        <input
          name="end"
          type="datetime-local"
          className="input w-full"
          defaultValue={dateInput(existing?.validUntil)}
        />
      </label>
      <label className="form-control block">
        Internal reason
        <textarea
          name="reason"
          className="textarea w-full"
          required
          minLength={5}
          maxLength={400}
        />
      </label>
      {!existing && <p>New codes are saved disabled. Enable a code when its offer is approved.</p>}
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save code'}
        </button>
        <button className="btn" type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
