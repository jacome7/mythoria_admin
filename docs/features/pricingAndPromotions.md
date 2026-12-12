# Pricing and promotion codes

_Last updated: 2026-12-12_

## Context

Manage credit packages at `/pricing`, service prices at `/services`, and marketing promotions at `/promotion-codes`.

## UI workflow

### Credit packages

1. `/pricing` lists packages and active/inactive state.
2. `/pricing/add` creates new packages.
3. `/pricing/edit/[id]` edits package metadata, credits, and price points.
4. Toggle action activates/deactivates packages without deletion.

### Service prices

In **Services Management**, edit `printedFasterDelivery` to set the Faster delivery add-on price. The starting price is 9 credits per order, regardless of the number of copies. Active pricing applies to eligible new print orders that select Faster delivery. Each paid order retains its original choice and charge.

### Promotion codes

1. `/promotion-codes` provides searchable code inventory.
2. `/promotion-codes/new` creates new codes with validity windows and limits.
3. `/promotion-codes/[id]` shows status plus redemption history.
4. Toggle action enables/disables a code while retaining history.
5. `/promotion-codes/[id]` can edit any create-time field only while the code has zero redemptions.
6. Delete is available only for inactive codes with zero redemptions, preserving redemption history for used codes.

## Backend and API touchpoints

- `GET/POST /api/credit-packages`
- `GET/PUT /api/credit-packages/[id]`
- `POST /api/credit-packages/[id]/toggle`
- `GET/POST /api/services`
- `GET/PUT /api/services/[id]`
- `GET/POST /api/admin/promotion-codes`
- `GET/PUT/DELETE /api/admin/promotion-codes/[id]` (`PUT` requires zero redemptions; `DELETE` requires inactive plus zero redemptions)
- `POST /api/admin/promotion-codes/[id]/toggle`
- `GET /api/admin/promotion-codes/[id]/redemptions`

## Database structure

- **mythoria_db**
  - `credit_packages`
  - `pricing`
  - `promotion_codes`
  - `promotion_code_redemptions`
  - `credit_ledger` (downstream redemption credit events)
