# Mythoria Admin MCP Server

The Mythoria Admin application exposes a fully functional **Model Context Protocol (MCP)** server natively within the Next.js App Router framework. This server allows AI assistants (like Claude Desktop, Cursor, Agentic Frameworks) to securely manage Mythoria's services and interact with our system databases.

## Integration Architecture

We implement the official `@modelcontextprotocol/sdk` on Next.js App Router route handlers. The `/api/mcp` endpoint uses stateless Streamable HTTP `POST` requests with finite JSON responses. Each request authenticates its principal, creates an isolated protocol server and closes it after the response is ready. No background SSE connection or in-memory session registry is required.

Transport update: 2026-10-27. Legacy SSE has been retired to let request-based Cloud Run billing stop between requests. Authenticated `GET` and `DELETE` requests return `405` with `Allow: POST`; optional GET streams are not offered. Authenticated requests to the old `POST /api/mcp/messages` endpoint return `410` with migration instructions. Missing or invalid credentials still return `401` on these routes.

## Endpoints

- **Connection type**: Stateless Streamable HTTP (`POST /api/mcp`), with JSON responses and `202` for accepted notifications
- **Local Endpoint**: `http://localhost:3001/api/mcp`
- **Production Endpoint**: `https://<admin-domain>/api/mcp`

## Security and Authentication

Due to the highly sensitive domain of admin tools, the MCP server forces strict authorization rules automatically on every connection and message attempt:

1. **Credentials**. Configure a distinct bearer secret for each client role. Use `PRINT_SUPPORT_MCP_KEY` for the Ops Center print-support connection. An unset key disables that credential.
2. **Bearer verification**. Every MCP request must send `Authorization: Bearer <your-secret-key>`. The print support credential exposes only the print support tools. `MCP_SECRET_KEY` retains administrative access. The two referral credentials retain their referral permissions. See [referrals](referrals.md).
3. **Timing-Safe Evaluation**: Verification utilizes constant-time string comparisons (`crypto.timingSafeEqual`) to prevent brute-force timing attacks against the secret configuration length.
4. **Audit trails**: Requests log a fixed `[MCP AUDIT] Streamable HTTP message received` marker, without logging client-controlled fields or error objects. Existing tool-level audit behavior is unchanged.

### Codex and streamable HTTP clients

- Transport is **streamable HTTP**: send MCP JSON-RPC requests to `POST /api/mcp` with `Authorization: Bearer <MCP_SECRET_KEY>`.
- Codex config should use the exact `/api/mcp` URL with `bearer_token_env_var = "MYTHORIA_ADMIN_MCP_SECRET"` and should not include a trailing slash.
- Initialization returns `application/json` in JSON response mode so clients do not receive the framework HTML fallback for unsupported methods.

### Migrating clients and local bridges

- Configure clients for Streamable HTTP at `/api/mcp`, using their existing bearer credential. Optional GET attempts receive `405`; a compatible client continues to use POST without reconnecting a stream.
- The bundled `scripts/start-mythoria-admin-mcp.ps1` bridge now uses `mcp-remote --transport http-only`. Restart existing bridge processes after updating the script.
- SSE-only clients must migrate before rollout. There is no legacy streaming endpoint enabled by default or as an automatic fallback.
- **URL shape**: Use exactly `/api/mcp` with **no trailing slash**. A request to `/api/mcp/` receives **308** to `/api/mcp`; many HTTP stacks drop or alter `Authorization` on redirect, which shows up as **401 Unauthorized** on the follow-up request.
- The client bearer must match the secret bound to its role on the serving Admin revision. Store it in Secret Manager and provide it to the matching OpenClaw connection using the existing secret injection mechanism. Keep the general Admin connection separate from the print support connection. A mismatch produces **401 Unauthorized**.
- `test_mcp.py` uses the Python SDK's Streamable HTTP client for read-only initialization and tool discovery.

### Validation and rollback

- Local regression coverage: `npm test -- --runInBand __tests__/api/mcp-transport.test.ts` uses the real MCP client and transport SDK, a read-only fixture tool and synthetic credentials. It checks admin, management and finance request isolation, initialization, optional GET handling, tool discovery, tool calls, authentication and protocol cleanup without accessing databases or paid APIs.
- Before promotion, smoke-test initialization, `tools/list` and an authorized read-only tool with each real client. Check that unauthenticated requests remain `401`, optional authenticated GET requests return promptly with `405`, POST responses are JSON and no `Mcp-Session-Id` is issued.
- After deployment, allow existing requests on the previous revision to drain, then use `scripts/check-mcp-costs.ps1 -Days 1` after a complete UTC day and `-Days 7` after seven complete days. Target zero successful streaming GET responses and less than one billable instance-hour per day, while checking tool failures and latency. These are acceptance targets, not measured savings. The script only reads logs and Monitoring metrics using `gcloud` credentials and reports incomplete or unavailable evidence as an error.
- Roll back to the previous known-good revision if real clients fail required read-only operations. The previous revision restores SSE and its one-hour timeout, so the previous cost exposure also returns. Restore matching client transport settings if those clients require SSE. A shorter timeout alone does not stop a reconnect loop.

## Supplied Services

The MCP Server implements 10 main business domain groups directly mapped into our existing `src/db/services` libraries. They possess full execution powers matching an administrator role.

### A & B. Project Statistics & Server Status

- `get_project_statistics`: KPIs and optional time-window analytics, including registrations, gross captured EUR payments, redeemed direct order value, EUR wallet grants, service activity by event type, AI token cost in EUR, stories and tickets. With **no arguments**, returns only `{ users, stories, openTickets }`. The ticket total includes open and in-progress tickets. With a **window**, the response adds `generatedAt`, `range` (preset or `custom`), `startDate`, `endDate`, `granularity` (`day` or `month` for `forever`), `summary` (window totals), and optional `daily` (merged buckets). The existing credit fields retain historical quantities in credits. The additive `directOrderValueCents` includes the EUR balance applied to consumed orders, and `walletGrantCents` counts posted grants. Each event in the daily series has `orderValueCents`. Arguments (all optional, validated together):
  - `range`: `7d` | `30d` | `90d` | `forever` (mutually exclusive with `startDate`/`endDate`).
  - `startDate` / `endDate`: ISO strings interpreted as **UTC calendar days**; both required together; max span **366** inclusive days for daily series.
  - `includeDaily`: if `true`, include `daily[]` with per-bucket fields (`dateKey`, `newRegistrations`, `revenue`, `transactions`, `totalServiceActions`, `directOrderValueCents`, `walletGrantCents`, `totalServiceCredits`, `serviceUsageByEvent`, `aiCostEUR`, `aiTokens`, `aiRequests`, `newStories`, `creditsGranted`, `newTickets`). Requires a window.
  - `includeAiBreakdowns`: if `true`, add `modelBreakdown` and `actionBreakdown` (same idea as `/api/ai-usage/stats`). Requires a window.
    If `workflows_db` is unavailable, `warnings` may include a note and AI fields will be zeroed.
- `get_server_status`: Query active instances for Mythoria health metrics.

_Last updated: 2026-08-04 - `restart_story_workflow` now uses the same durable, zero-credit Pub/Sub dispatcher as the Admin UI and exposes `published` or `retrying`. Prior: 2026-07-01 - added fiscal document list/detail/issue-count/retry tools for KeyInvoice operations. Prior: 2026-06-14 - list tools serialize arrays inside named object keys for SDK result validation. Prior: 2026-05-17 - `/api/mcp` now supports streamable HTTP `POST` for Codex clients while preserving legacy SSE._

### C. User Management

- `list_users`: Paginate over core author attributes. Tool text serializes as `{ "users": [...] }`.
- `get_user_details`: Read the user profile, euro balance (`balanceCents`), and historical credit balance (`legacyCredits`). Use Admin Direct payments for adjustments.

### D. Stories Management

- `list_stories`: Survey the master catalog for published and drafted materials. Tool text serializes as `{ "stories": [...] }`.
- `get_story_details`: Explore deep content routing values.
- `restart_story_workflow`: Correct a failed story generation without charging the author. The tool persists a zero-credit durable request, attempts Pub/Sub delivery, and returns `published` or `retrying`; completion sends the customer a fresh story email.

### E. Tickets

- `list_tickets`: Retrieve operational queues. Tool text serializes as `{ "tickets": [...] }`.
- `update_ticket_status`: Assign transitions through the resolution queue securely (`open`, `in_progress`, `resolved`, `closed`).

#### Print support (2026-12-03)

Configure the Ops Center print-support client with `PRINT_SUPPORT_MCP_KEY`. The dedicated credential exposes the two print tools below. The legacy admin credential also exposes them. The referral credentials have separate tool inventories.

- `get_print_order_support_context` takes the actual inbox `senderEmail` and an optional `orderReference`. Use the eight-character order number, a ticket reference such as `#12AB`, or a full print-request or ticket UUID. The WebApp checks the frozen purchaser address and the paid customer order. A uniquely matched order returns status, delivery priority and the recorded Faster delivery surcharge in euro cents or historical credits, current proof version and availability, recorded carrier tracking when available, and the localized customer `orderUrl`. With `needs_reference`, ask for the order number from the confirmation email or My Stories. With `unmatched`, ask the customer to check the reference and contact support from the email used to order. The tool gives the same result for a missing order, an ambiguous match, and a different purchaser.
- `record_print_support_request` takes the Gmail API `sourceMessageId`, actual `senderEmail`, ISO `receivedAt`, and primary `requestType`. Pass `additionalRequestTypes` for other intents in the same email, plus `orderReference` and `proofVersion` when present. Request types include `status`, `tracking`, `proof_approval`, `proof_objection`, `address_change`, `cancellation`, `refund`, `replacement`, and `other`. Use message metadata read from the authorized support inbox and keep the original message in Gmail. The authenticated MCP principal supplies the actor. Repeated processing of the same Gmail message uses its saved triage outcome. Objections, cancellation requests, or address corrections can apply a protective hold when WebApp validates the current order. A simple approval email is recorded on the original ticket. The purchaser can approve the current proof on the signed-in order page for early release.

Share `orderUrl` so the customer can sign in to review, download, or track their order. The response includes only the order details needed for support. For multiple intents, record the email once. Cancellation takes precedence, followed by address change, proof objection and approval. Direct staff to the original message for context. Escalate proof objections, cancellation, and address changes promptly while the book may still go to print or ship. Use routine staff follow-up for refund, replacement, or other requests unless the customer reports an active shipment or an imminent deadline. Keep routine status, tracking, and proof-copy replies tied to the verified order.

For a proof-specific request, read the version from the proof the customer replied to. If the version is unclear, omit it. A simple acknowledgment needs no further action. Escalate an objection so staff can identify the affected version. Use the Gmail message ID for the individual incoming email. A thread can contain several emails with different requests. Address and cancellation requests apply to the order and can arrive before a proof exists.

On a retry, send the same message identity, sender, timestamp, intents and proof evidence. A conflict calls for staff review of the original email. If a protective hold is reported, tell the purchaser that the team will review their request. A hold does not confirm a cancellation, an address correction or a refund. When the result calls for staff intervention after submission, avoid promising that the printer can stop the job. Keep replies in the existing Ops Center email workflow.

For rollout, ship the WebApp print commands and signed-in purchaser page first, then Admin. To enable the dedicated client, bind a distinct Secret Manager value as `PRINT_SUPPORT_MCP_KEY` on Admin and configure the existing Ops Center connection with that bearer. Verify that `tools/list` shows exactly the two print tools. A read-only call to `get_print_order_support_context` with a sender and no reference should return `needs_reference`. Enable intake after these checks.

### F. Blog Content

- `list_blogs`: View general news outputs.
- `create_blog` / `update_blog`: Manage global draft models. `update_blog` upserts provided translations by `(post_id, locale)`, so existing locale rows are updated in place, including `contentMdx`.
- `translate_blog`: Save one localized translation directly. Existing locale rows are updated in place by `(post_id, locale)`, including `contentMdx`.
- `update_blog_status`: Push live or strip document access entirely globally (`publish`, `archive`).

### G. Email Marketing

- `list_campaigns`: Track bulk email lifecycles.
- `create_campaign` / `edit_campaign` / `get_campaign_details`: Directly manage Handlebars templates inside DB layers.
- `pause_campaign`: Securely dispatch "paused" lifecycle transitions explicitly halting notification service aggregations.
- `resume_campaign`: Transition a **paused** campaign back to **active** (same `id` + `adminEmail` audit fields as `pause_campaign`).
- `mark_email_bounced`: Mark an email as `hard` or `soft` bounced across both leads and registered users. Matching is case-insensitive; the tool is idempotent and returns separate lead/user match counts. Never use a sender or forwarding address from a bounce notice as the recipient key.

### H. FAQs

- `list_faqs` / `get_faq_details`: Check active queries.
- `create_faq` / `update_faq` / `delete_faq`: Fully CRUD the content arrays.

### I. Fiscal Documents

- `list_fiscal_documents`: List KeyInvoice fiscal documents with page, limit, status, needs-attention, error, customer mode, provider, date-window, search, and sort filters. Tool text serializes as `{ "fiscalDocuments": [...], "pagination": {...} }`.
- `get_fiscal_document_details`: Return one fiscal document with payment order, author, KeyInvoice customer, retry state, PDF metadata, and a redacted `fiscal_document_events` timeline.
- `get_fiscal_document_issue_counts`: Count failed, stale pending, stale issuing, credit-note-required, and total fiscal documents needing attention.
- `retry_fiscal_document_keyinvoice`: Retry one due `pending` or `failed` document through `mythoria-webapp`; requires `id` and `adminEmail`, sends source `mythoria-admin-mcp`, and preserves the existing idempotent KeyInvoice issuer boundary.

### J. Historical promotion codes

- `list_promo_codes`: List historical credit promotion codes.
- `get_promo_code_details`: Read a historical code and its redemption totals.

### KeyInvoice recovery reservation (migration required)

`reserve_fiscal_document_recovery` is available only to authenticated legacy-admin principals. It accepts `id`, `orderId`, `expectedUpdatedAt`, a caller-generated cryptographically random token of at least 32 base64url characters, and `payload` (JSON encoded as a UTF-8 string, maximum 20,000 characters). It returns the payload SHA-256 and 15-minute expiry, never the token. The authenticated principal supplies the actor. Payload hashing parses JSON, recursively sorts object keys by JavaScript UTF-16 ordering, preserves array order, and uses JSON.stringify UTF-8 bytes; resubmit semantically identical JSON. The token must be handled as a secret and is never stored or logged by this service.

`transition_fiscal_document_recovery` accepts the same id, orderId, payload, token and state; the actor is derived from authentication. `submitted` marks the operation as potentially dispatched before an external operation; this tool does not call KeyInvoice. `cancelled` is permitted only from reserved (including expired). `reconciled` is permitted only from submitted and requires `identity` containing nonempty trimmed `docType`, `docSeries`, `docNum`, ISO UTC `issuedAt`, and `reason` (at least three characters), plus explicit `confirm: true`. Optional `fullDocNumber` and `atDocCodeId` preserve the verified official number and AT code rather than replacing them with a fallback. Verify the actual remote invoice before reconciliation; reconciliation records identity and locally marks issued. A submitted reservation never expires into retryability. The existing manual mark-issued path refuses issuing rows and active recovery.

Before deploying, apply the webapp-owned migrations 0046–0048. Token ledger rows must never be deleted; state changes in place transactionally. Migration 0048 creates the unique partial identity index on `(provider, doc_type, coalesce(doc_series, ''), doc_num)` where `doc_num` is non-null, and fails on duplicates. This database index is required to prevent identity races across all writers; application duplicate checks alone are insufficient. Do not deploy either service until migrations and cross-service concurrency verification are complete.

#### Disposable PostgreSQL verification

The opt-in `__tests__/db/services/fiscal-recovery.postgres.integration.test.ts` exercises the actual Drizzle recovery transactions, the webapp worker SQL predicates, fiscal baseline migration 0028 and additive migrations 0046–0048 against a disposable PostgreSQL 17 instance. It never reads application DB connection variables; it skips by default. It accepts only `KEYINVOICE_RECOVERY_TEST_SOCKET=/path/to/keyinvoice-recovery-pg-test-<suffix>/socket`, with a private parent containing `TEST_ONLY` whose contents are `keyinvoice-local-test-only` followed by a newline, and connects to database `keyinvoice_recovery_local_test` as `postgres` over that Unix socket. Set `KEYINVOICE_RECOVERY_TEST_PORT` if the isolated server uses a different port from 5432. The test DROPS the public schema in that explicitly disposable database before recreating its fixture. Do not point this harness at any existing database or copy production credentials into it.

Run with `npm test -- --runInBand --watch=false --runTestsByPath __tests__/db/services/fiscal-recovery.postgres.integration.test.ts` after explicitly supplying the isolated test socket. Cover migration duplicate rejection, worker-versus-recovery claims, token replay, one-shot submission, expiry, idempotent reconciliation, rollback/audit consistency and unique remote identity races. The ordinary fiscal regression suites use mocked databases. No test emits an invoice or contacts KeyInvoice.

## Transport diagnostics

Filter structured logs by `component=admin-mcp`. The server records bounded method and protocol categories, status and JSON-RPC error code. Unsupported version responses list the supported dates for a fresh initialize handshake. Clients should send the negotiated date on later POSTs and never blindly replay a write. GET and DELETE return 405 for authenticated clients because this transport is stateless.
