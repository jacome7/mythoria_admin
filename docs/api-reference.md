# Mythoria Admin Portal – API Reference

This reference highlights the REST endpoints implemented under `src/app/api/**`. Use it alongside the source TypeScript types (`src/db/services.ts`, `src/services/**`, and the `zod` schemas inside each route) to keep behavior in sync.

## Authentication & headers

- Every request requires a valid NextAuth session; use the client/route helpers in `src/auth.ts` when calling APIs from the UI.
- Service-to-service calls (email providers, job workers) supply `Authorization: Bearer <ADMIN_API_KEY>` or `X-API-Key`. Validate keys through `/api/ping` before writing automation.
- All routes return JSON with `{ error, message }` metadata on failures. Stick to the existing HTTP status codes (401 for unauthenticated, 403 for disallowed domains, 422 for validation errors).

## Endpoint map

MCP transport update (2026-10-27): `POST /api/mcp` accepts authenticated JSON-RPC over stateless Streamable HTTP. Authenticated `GET` and `DELETE /api/mcp` return `405` with `Allow: POST`; authenticated `POST /api/mcp/messages` returns `410` because legacy SSE is retired. These MCP routes use their existing bearer credentials rather than a NextAuth session; missing or invalid credentials return `401`. See [MCP migration and validation](mcp.md).

| Area | Method + path | Notes |
| ------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | --- | ---------- |
| Health | `GET /api/health` | Lightweight DB + downstream probe. Add `?debug=true` for env metadata. |
| Health | `GET /api/server-status` | Aggregated status card data (env parity, Pub/Sub, Notification Engine). |
| Health | `GET /api/ping` | API-key validation for service-to-service traffic. |
| Users | `GET /api/admin/users` | Paginated admin directory. Query params: `page`, `limit`, `search`, `sortBy`, `sortOrder`. |
| Users | `GET /api/admin/users/registrations` | Aggregated author registrations for the dashboard chart (`range=7d                                                                                                               | 30d                      | 90d | forever`). |
| Partners | `GET /api/admin/partners` | List partner directory entries (ordered by display order, then name). |
| Partners | `POST /api/admin/partners` | Create a partner record. Validates short description JSON, email, and E.164 phone format. |
| Partners | `GET /api/admin/partners/[id]` | Fetch a single partner by id. |
| Partners | `PUT /api/admin/partners/[id]` | Update a partner record. |
| Partners | `DELETE /api/admin/partners/[id]` | Delete a partner record. |
| Promotions | `GET /api/admin/promotion-codes` | Paginated historical promotion-code inventory with `search`, `type`, and `active` filters. |
| Promotions | `GET /api/admin/promotion-codes/[id]` | Fetch promotion-code detail plus redemption aggregates. |
| Promotions | `GET /api/admin/promotion-codes/[id]/redemptions` | Paginated redemption history for a promotion code. |
| Fiscal Docs | `GET /api/admin/fiscal-documents` | Paginated fiscal document monitor. Query params: `page`, `limit`, `status`, `needsAttention`, `hasError`, `customerMode`, `provider`, `dateFrom`, `dateTo`, `q`. |
| Fiscal Docs | `GET /api/admin/fiscal-documents/[id]` | Fiscal document detail with payment order, author, KeyInvoice customer, and redacted event timeline. |
| Fiscal Docs | `GET /api/admin/fiscal-documents/issues/count` | Counts failed, stale pending, stale issuing, and correction-required fiscal documents. |
| Fiscal Docs | `GET /api/admin/fiscal-documents/[id]/pdf` | Streams the issued fiscal document PDF from the private storage bucket after admin authorization. |
| Fiscal Docs | `POST /api/admin/fiscal-documents/[id]/retry` | Proxies single-document retry to `mythoria-webapp`; only due `pending` or `failed` documents are accepted. |
| Fiscal Docs | `POST /api/admin/fiscal-documents/[id]/mark-issued` | Marks an eligible fiscal document as locally issued after manual KeyInvoice/accounting verification. Requires document identity, issued date, reason, and explicit confirmation. |
| Leads | `GET /api/admin/leads` | Paginated leads table with filters (`status`, `language`). |
| Leads | `POST /api/admin/leads` | Upsert a single lead (email + language required). |
| Leads | `POST /api/admin/leads/bulk` | Bulk status changes (e.g., set `emailStatus` to `hard_bounce`). Requires API key. |
| Leads | `POST /api/admin/leads/import` | CSV upload endpoint used by the admin UI (multipart form data). |
| Stories | `GET /api/admin/stories` | Story moderation feed. Query params: `page`, `limit`, `search`, `status`, `featured`, `target_audience`, `novel_style`, `graphical_style`, `sortBy`, `sortOrder`. |
| Stories | `PATCH /api/admin/stories/[id]` | Update status/moderation metadata. |
| Stories | `POST /api/admin/stories/[id]/generate-audiobook` | Dispatches privileged narration jobs without touching credits. Body: `{ voice?, includeBackgroundMusic, premiumRevision? }`. Missing or empty `voice` uses the recommendation for the audience. An unknown voice returns 400. Premium requests pin the currently published revision and write a staff audit event. |
| Stories | `GET /api/admin/stories/[id]/audio/[chapterIndex]` | Plays a conventional chapter or premium audiobook by zero-based track index. Premium audio requires the current `runId` and uses the authenticated SGW proxy. The Story Actions panel plays and downloads new premium narrations as one MP3 at index `0` (`download=1` for attachment). Existing premium page tracks retain their printed page labels and original indexes. |
| Stories | `GET /api/admin/stories/[id]/audio/[chapterIndex]` | Streams proxied chapter audio from Cloud Storage so admins can listen per chapter. |
| Workflows | `GET /api/workflows` | Workflow run history + filters. |
| Workflows | `GET /api/workflows/[runId]` | Detailed run diagnostics. |
| Workflows | `GET /api/workflows/token-usage` | Aggregated token + cost analytics. |
| Tickets | `GET /api/tickets` | Support ticket list with `status`, `category`, `priority`, `search`, `page`, `limit` query params. |
| Tickets | `POST /api/tickets` | Create a ticket (contact, print request, payment). UI and public forms hit the same handler. |
| Tickets | `GET /api/tickets/[id]` | Full ticket detail + comments. |
| Tickets | `PATCH /api/tickets/[id]` | Update status or priority. |
| Tickets | `POST /api/tickets/[id]/actions` | `paymentNotReceived` closes an eligible legacy MB Way ticket after five days. `confirmPayment` returns HTTP 410. |
| Tickets | `POST /api/tickets/[id]/comments` | Append comments (`isInternal` toggles private notes). |
| Tickets | `GET /api/tickets/metrics` | Dashboard stats for the Tickets widget. |
| Notifications | `GET /api/mail-marketing/*` | Proxy routes for notification-engine APIs (campaign controls, stats). |
| Postmaster | `GET /api/postmaster/traffic-stats` | Google Postmaster telemetry for deliverability dashboards. |

`GET /api/admin/marketing/snapshot` serves the authenticated marketing dashboard. It accepts `range=today|yesterday|7d|30d|custom`. Use `from` and `to` with `custom`, both inclusive UTC calendar dates. It returns business, traffic, provider, coverage and contribution aggregates with independent availability. See the [metric definitions](features/marketing-analytics.md).

Authenticated read endpoints for historical packages, service prices and credit promotion codes remain available. Former writes to `/api/credit-packages`, `/api/services` and `/api/admin/promotion-codes` return HTTP 410, including status toggles. See [euro pricing and historical promotion codes](features/pricingAndPromotions.md).

### Paid & admin print fulfillment

- `GET /api/admin/stories/[storyId]/premium-print?revision=<uuid>` reads the current published edition's PDF export status. `POST` starts or retries a staff export with an authorized Admin session and trusted request origin. The response lists the available parts when ready.
- `GET /api/admin/stories/[storyId]/premium-print/[runId]/[part]?revision=<uuid>` authorizes and audits an individual PDF download and redirects to a five-minute, generation-pinned GCS URL. Supported parts are `interior`, `cover`, `interiorCmyk` and `coverCmyk`.

- `POST /api/admin/print` accepts `getConfig` and `setConfig` for print settings, plus `get`, `select`, `prepare` (optional `runImmediately`), `revise`, `hold`, `clear`, `correctShipping`, `correctSquareEdition`, `submit`, `reconcile`, and `cancel` (`reason`) with a linked `ticketId`. Revising requires the displayed `proofVersion`. Lulu submission requires the current `confirmationId`, `checkedInbox: true`, and `confirmedTotalEur`.
- On an active, proof-ready Lulu ticket, `refreshShipping` fetches current tracked offers and `selectShipping` saves a quoted `shippingLevel`. Both commands take the linked `ticketId`, current `confirmationId`, and `proofVersion`. Read the updated quote and its confirmation ID from the response before releasing. Only `submit` can create a Lulu job.
- `GET /api/admin/stories/[storyId]/lulu-print` reads the published edition, eligible paid-ticket matches, and the customer's delivery address candidate for a new Admin shipment. For legacy entry, pass `legacyTicketId` and the ticket's `requestedThrough` timestamp. The response is private and uncached.
- `POST /api/admin/stories/[storyId]/lulu-print` accepts an `intentId` (UUID), product, copy count, purpose, provider, confirmed shipping details, and an optional `legacyTicketId`. It returns the linked ticket and preparation status, or a `possible_match` result with existing tickets. Use `allowRepeat: true` to confirm a separate Admin shipment. For an unlinked legacy ticket with possible paid matches, compare the tickets and send `confirmSeparateLegacyShipment: true` with the same intent to proceed on the original ticket. Send `{ operation: 'recover', intentId }` to recover a pending or completed attempt.
- `GET /api/admin/stories/[storyId]/print-orders` reads the published edition, eligible paid-ticket matches, and the customer's delivery address candidate for a new Admin shipment. For legacy entry, pass `legacyTicketId` and the ticket's `requestedThrough` timestamp. The response is private and uncached.
- `POST /api/admin/stories/[storyId]/print-orders` accepts an `intentId` (UUID), product, copy count, purpose, provider, confirmed shipping details, and an optional `legacyTicketId`. It returns the linked ticket and preparation status, or a `possible_match` result with existing tickets. Use `allowRepeat: true` to confirm a separate Admin shipment. For an unlinked legacy ticket with possible paid matches, compare the tickets and send `confirmSeparateLegacyShipment: true` with the same intent to proceed on the original ticket. Send `{ operation: 'recover', intentId }` to recover a pending or completed attempt. Creation calls the WebApp's `createAdminOrderV2` operation. Keep the same route and intent when checking a request during a partial rollout or rollback.
- `POST /api/admin/stories/[storyId]/lulu-print` remains available for authorized clients using the legacy payload. An intent-bearing client must use `print-orders`.
- `POST /api/admin/print` accepts `acceptLayout`, `fixLayout`, and `recheckLayout` with `ticketId`, `proofVersion`, and `proofIdentity`. The `forceAcceptLayout` command requires the same fields, `visualReviewConfirmed: true` and a private `justification` of 1–1,000 characters after trimming. It requires a successful Admin audit write before forwarding and WebApp verifies eligibility against the current proof. It accepts `assignPrinter` with `partnerId` and `proofVersion`. `previewPrinter` accepts `proofVersion`, `subject`, and `bodyText`; it returns the server-rendered email and a `previewId`. `sendPrinter` additionally requires the same `previewId` and `checkedInbox: true`. `verifyPrinter` reads the existing outcome for the current `reservationId`. `retryPrinter` also requires the `reservationId`, plus `verifiedNotSent: true` and `reason` and only returns the order to manual release.
- Print settings include `automaticPartnerRelease` (defaults off) and the response includes `eligiblePartnerCount` for current eligible orders. A new activation requires `inboxVerified: true` and a known backlog count. The count is `null` when unavailable. Staff can still pause the worker.
- Service-only `POST /api/tickets/print-dispatch-eligibility` accepts `ticketId` and `printRequestId` with the Admin API key. It returns `{ eligible }` for the supplied order link and active ticket status.
- `POST /api/admin/print/manual` returns `410`. Reload the ticket and use the printer preview and send commands.
- `POST /api/admin/print` with `operation: "cancelBeforeDispatch"`, linked `ticketId` and `reason` permanently cancels an order before supplier reservation. It records the operator, stops preparation and starts any refund due. The existing `cancel` command still handles submitted, cancellable Lulu jobs.
- `POST /api/tickets/paid-print` and `POST /api/tickets/admin-print` require the service API key and an `orderDetails` object with `fulfillmentVersion: 1` and a valid `printRequestId`. `admin-print` also supports linking an existing unlinked `legacyTicketId`. The original `POST /api/tickets` keeps unversioned print tickets on the legacy workflow.
- `POST /api/admin/stories/[storyId]/request-print` returns `410`. Use **Upgrade this print ticket** on the original legacy ticket.

Both fulfillment routes require an authorized Admin session. See [print fulfillment operations](print-fulfillment.md) for the staff workflow and runtime settings.

### Print orders queue

`GET /api/tickets/print-orders` requires an authorized Admin session. Use `search` for the book title, order reference, or ticket ID. `purpose` accepts `customer`, `staff_proof`, `admin_order`, or `legacy`. `action` accepts `needs_attention`, `awaiting_review`, `ready`, `with_supplier`, `preparing`, `legacy`, or `closed`. `sort` accepts `updated_desc` (default), `updated_asc`, or `title_asc`. The last-updated sort uses the latest ticket, print request, or fulfillment update. Ticket ID breaks ties.

The response returns `data`, counts per action for the current search and purpose, and `pagination.total` for the current action filter. `limit` defaults to 25 and accepts 1–100. Start at `page=1`. Pass `pagination.nextCursor` as `after` or `pagination.previousCursor` as `before` for subsequent pages, and increment or decrement `page` for the displayed page number. Keep the search, filters and sort fixed during cursor navigation.

Each request reads the print ticket category in bounded batches from `backoffice_db` and matches fulfillment and story records by indexed IDs in `mythoria_db`. Exact counts consider all matching tickets, including legacy tickets. The join retains one page and one batch in application memory. The queue uses stored fulfillment state and supplier status. Live release requirements and private proof previews are evaluated in ticket detail.

`POST /api/tickets/[id]/print-owner` accepts `{ "action": "claim" }` or `{ "action": "release" }` from an authorized Admin session. It returns `409` when the ticket is closed or assigned to another staff member. Ticket ownership appears in the queue's `owner` field.

### Email campaigns

| Area      | Method + path                                  | Notes                                                                                                        |
| --------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Campaigns | `GET /api/email-campaigns`                     | Paginated campaign list. Query params: `page`, `limit`, `status`.                                            |
| Campaigns | `POST /api/email-campaigns`                    | Create a draft campaign. Body: `{ title, description?, audienceSource, dailySendLimit?, startAt?, endAt? }`. |
| Campaigns | `GET /api/email-campaigns/[id]`                | Campaign detail with joined assets.                                                                          |
| Campaigns | `PATCH /api/email-campaigns/[id]`              | Update metadata and/or upsert locale assets via `assets` array in body.                                      |
| Campaigns | `DELETE /api/email-campaigns/[id]`             | Delete campaign (only `draft` or `cancelled` status).                                                        |
| Campaigns | `POST /api/email-campaigns/[id]/activate`      | Transition: draft/paused -> active.                                                                          |
| Campaigns | `POST /api/email-campaigns/[id]/pause`         | Transition: active -> paused.                                                                                |
| Campaigns | `POST /api/email-campaigns/[id]/cancel`        | Transition: any non-terminal -> cancelled.                                                                   |
| Campaigns | `POST /api/email-campaigns/[id]/duplicate`     | Create a draft copy of a campaign (settings + assets).                                                       |
| Campaigns | `POST /api/email-campaigns/[id]/send-batch`    | Trigger manual batch send (proxied to Notification Engine).                                                  |
| Campaigns | `POST /api/email-campaigns/[id]/send-sample`   | Send test email. Body: `{ locale, email, variables? }`.                                                      |
| Campaigns | `GET /api/email-campaigns/[id]/audience-count` | Estimated recipient count based on the campaign's current filter tree.                                       |
| Campaigns | `GET /api/email-campaigns/[id]/progress`       | Sent/failed/skipped counts + batch history.                                                                  |

### Blog management

| Area | Method + path                 | Notes                                                                                                                                                                                            |
| ---- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Blog | `GET /api/admin/blog`         | Paginated list with `status`, `locale`, and `search` filters.                                                                                                                                    |
| Blog | `POST /api/admin/blog`        | Creates a draft. Response includes `fieldLimits` and optional `warnings` when data needs sanitizing.                                                                                             |
| Blog | `GET /api/admin/blog/[id]`    | Returns `{ data, fieldLimits }` so the editor can enforce live DB limits.                                                                                                                        |
| Blog | `PUT /api/admin/blog/[id]`    | Updates hero image, status, and translations. Response shape: `{ data, fieldLimits, warnings }`. Summaries exceeding the DB column length are truncated server-side and surfaced via `warnings`. |
| Blog | `DELETE /api/admin/blog/[id]` | Deletes the post plus translations.                                                                                                                                                              |

`fieldLimits` mirrors the active PostgreSQL schema (values pulled from `information_schema` at runtime) and exposes `{ slug, title, summary }` maximum lengths. Clients should prefer these numbers over hard-coded limits. When the API returns `warnings` (e.g., "Summary for en-US exceeded 500 characters and was truncated."), keep the editor open, highlight the affected locale, and let the author decide whether to revise or accept the shorter summary.

Keep the OpenAPI file (`docs/mythoria-admin-openapi.yaml`) aligned with this table when you add or rename routes.
Cross-service campaign rollout and validation details: `../../docs/EMAIL_CAMPAIGNS.md`.

### FAQ management

| Area | Method + path                          | Notes                                                                                                                              |
| ---- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| FAQ  | `GET /api/faq/entries`                 | Paginated FAQ entries with search, locale, section, FAQ key, publish status, and sort controls.                                    |
| FAQ  | `POST /api/faq/entries`                | Creates a FAQ entry. New entries are published by default unless `isPublished` is set to `false`.                                  |
| FAQ  | `POST /api/faq/entries/[id]/translate` | Translates a single FAQ to missing locales via Story Generation Workflow and publishes the created translations.                   |
| FAQ  | `POST /api/faq/entries/bulk-translate` | Starts a server-side bulk translation job for multiple FAQ IDs. Poll status with `GET /api/faq/entries/bulk-translate?jobId=<id>`. |

## Response shapes

- **Use the exported types** – `adminService`, `TicketService`, and the workflow helpers already expose TypeScript interfaces. Re-export or import those types in your UI components/tests to avoid drift.
- **Validation** – Route handlers rely on `zod` schemas stored beside each API (`src/app/api/**/schema.ts` when present). Update those schemas first, then adjust services/tests.
- **Pagination objects** – Follow the existing `{ page, limit, totalPages, totalCount, hasNext, hasPrev }` structure returned by `adminService`. Reuse that contract when adding list endpoints.
- **Fiscal payload redaction** – Fiscal document event payloads recursively redact likely secret fields before they are returned to the browser.

## Error handling

- Wrap route logic in `try/catch` and log with `console.error` (logs are shipped to Cloud Logging).
- Return `{ error: string, message: string, timestamp: new Date().toISOString() }` for unexpected failures—see `/api/admin/leads` for an example.
- Reuse the centralized domain checks (`ALLOWED_DOMAINS` from `src/config/auth.ts`) to avoid duplicating logic per route.

## Testing

- UI tests live in `__tests__/components/**`; API handlers expose pure helpers that can be unit-tested through the services (`adminService`, `TicketService`, etc.).
- When you touch API contracts, update mocks in `__tests__/` and fixtures under `src/services/__tests__` if they exist.

---

_Last updated: June 14, 2026_

## Referral platform v1 (2026-09-09)

See the [referral implementation and operations guide](referrals.md) for this service's responsibilities, updated contracts, configuration, schema ownership and validation. The feature is implemented locally; production migration, deployment and pilot activation require their separate rollout checkpoints.

## Direct payments

The Revenue overview uses `GET /api/admin/revenue/snapshot`. Its EUR revenue totals measure gross external cash captured before refunds. The snapshot uses payment completion time and includes qualifying historical and direct receipts. For service activity, `GET /api/admin/usage/service` reports tracked historical actions and consumed direct purchases. Both endpoints accept `range=7d|30d|90d|forever` and return `totalOrderValueCents` for direct purchases in the selected window (under `usageSummary` in the Revenue response). This amount includes balance spent and is attributed to the order's capture date. Historical credit quantities stay in their existing fields.

`POST /api/admin/direct-payments` authenticates the Admin user, checks the request origin, and forwards overview, grant status, grant, refund and failed-edit operations to WebApp's OIDC-protected internal command API. Mutations are audited, including unconfirmed outcomes that require reconciliation before retrying. `grantStatus` accepts `notifyAmountCents` from a trusted origin to recover email delivery for a matching posted grant. The email uses the journal entry UUID. Recovery stays available when `DIRECT_PAYMENTS_ENABLED` pauses grants. See the [cross-service guide](../../docs/DIRECT_PAYMENTS.md).

Revenue → Direct payments shows the settled, pending and available refund amounts for each order. The refund form uses the available amount as its limit and is available only when WebApp reports a positive amount. The refund command rechecks availability when the operator submits the form.

A successful manual lookup clears previous notices. The automatic refresh after a refund or balance grant keeps the outcome visible. If that refresh fails, the page prompts the operator to look up the overview again.

**Returned to balance** shows the amount WebApp has posted back to the purchaser's wallet. It includes released wallet funds and any external funds the purchaser chose to convert to wallet balance. **Refunded** shows the amount returned through Stripe. An older WebApp overview without a wallet return total displays a dash in **Returned to balance**.
