# Ticketing and support workflows

_Last updated 2026-12-15_

## Context

Ticket operations include queue overview (`/tickets`) and deep incident handling (`/tickets/[id]`). Historical MB Way tickets show the original request and recorded outcome. Customer emails link directly to user profile pages (`/users/{userid}`) with automatic author resolution by user ID or email lookup across `mythoria_db`.

## UI workflow

1. Queue view loads tickets with status/category/priority filters and metrics cards.
2. Selecting a ticket opens the conversation, customer info, and metadata timeline.
3. Customer email in Customer Information and Additional Information links to the user's detail page (`/users/{userid}`).
4. Agents can change status, add comments, and execute context actions.
5. For a received legacy MB Way transfer, reconcile the transfer and review the customer's euro balance in **Revenue > Direct payments** before making any adjustment. Agents can close an unresolved MB Way request after five days if no transfer arrived.

## Backend and API touchpoints

- `GET /api/tickets`
- `GET /api/tickets/metrics`
- `GET/PATCH /api/tickets/[id]`
- `POST /api/tickets/[id]/comments`
- `POST /api/tickets/[id]/actions` accepts `paymentNotReceived` for eligible legacy MB Way requests. The former `confirmPayment` action returns HTTP 410.

## Database structure

- **backoffice_db**
  - `tickets`
  - `ticket_comments`
  - `ticket_notification_config`
- **mythoria_db** stores the customer information shown in ticket details.

Legacy MB Way tickets link to Direct payments with the ticket context and the verified customer when available. Reconcile received transfers against the original provider or bank evidence. Review unresolved WebApp payment cases in `payment_reviews` by `key`, `author_id`, `reason`, `created_at`, and `resolved_at`. An Admin goodwill grant is recorded separately from an actual receipt. **Payment not received** remains available after five days and closes the ticket without a new customer email.
