# Mythoria Admin Portal – Agent Guide

For notification event IDs and accepted-versus-sent responses, see [email delivery](docs/email-delivery.md). Credit/refund helpers require the actual ledger or payment ID; sending schemas are owned by Notification Engine. Keep its historical cutover and unknown-send holds intact.

Use this playbook whenever you script or automate changes in the repo.

## Mission control

- Keep admin routes locked behind the existing NextAuth helpers in `src/middleware.ts` and `src/auth.ts`.
- Prefer `src/services/**` and Drizzle helpers for data access; avoid wiring DB clients directly inside UI components.
- Update docs in the proper Diátaxis bucket (`docs/README.md`) every time you touch behavior so Copilot knowledge stays current.[^1]

## Core guardrails

1. **Authentication** – Reuse the existing session guards and `ALLOWED_DOMAINS` checks; never bypass them for convenience.
2. **Three databases** – Clarify whether the change touches `mythoria_db`, `workflows_db`, or `backoffice_db`, and update both `src/db/schema/**` and `env.manifest.ts` together.
3. **Observability** – Pipeline errors through structured logs (`console.error`) so Cloud Logging keeps context.
4. **Formatting** – Run `npm run format:fix` after editing Markdown/TSX to align with the Prettier config.

## Workflow checklist

1. Sync instructions in `.github/instructions/general.instructions.md` before editing.
2. Create or update docs in the right Diátaxis category and timestamp significant changes.
3. Run `npm run lint`, `npm run typecheck`, `npm run test`, and any affected `npm run db:*` scripts before handing work back.
4. Summarize assumptions and alternatives in PR descriptions so reviewers can challenge decisions early.

## Fast commands

| Purpose          | Command                                                          |
| ---------------- | ---------------------------------------------------------------- |
| Install deps     | `npm install`                                                    |
| Dev server       | `npm run dev -- --port 3001`                                     |
| Build + start    | `npm run build && npm run start -- --port 3001`                  |
| Quality gates    | `npm run lint && npm run typecheck && npm run test`              |
| Format           | `npm run format:fix`                                             |
| Database tooling | `npm run db:generate`, `npm run db:migrate`, `npm run db:studio` |

## Knowledge map

- `docs/ARCHITECTURE.md` – runtime slices, data layout, extension checklist.
- `docs/deployment.md` – Cloud Run + Cloud Build promotion playbook.
- `docs/authentication.md` – Google OAuth setup and guard reuse.
- `docs/api-reference.md` – current route map and validation notes.
- `docs/features/emailMarketing.md` – multi-campaign email marketing system (schema, API, UI, compliance).
- `../docs/EMAIL_CAMPAIGNS.md` – cross-service campaign runbook and Phase 4 validation checklist.
- Specialized guides (CSV import, bounce API, Postmaster, ticketing) live next to those files; link them from `docs/README.md` when you add new surfaces.

## Print fulfillment (2026-11-24)

WebApp owns paid orders, proof versions, provider settings and supplier authorization. The initial provider is None / manual. Admin links checkout tickets to print requests and forwards authenticated proof and printer commands to WebApp. WebApp owns the exact email preview, supplier reservation and delivery. The service API checks that a ticket is active and linked before automatic partner dispatch. See [print fulfillment operations](docs/print-fulfillment.md) for the OIDC contract, legacy ticket flow and rollout prerequisites.

Phase 2 uses the original ticket for legacy upgrades. Reuse WebApp’s order intent when retrying a staff shipment. The staff destination address book belongs to Admin’s backoffice database. Its schema, owner-scoped API and release command are documented in [print fulfillment operations](docs/print-fulfillment.md#saved-staff-destinations).

Ops Center owns support email intake. Use the [print support MCP tools](docs/mcp.md#print-support-2026-12-03) to look up a paid purchaser order or record an incoming message. WebApp owns the canonical order and protective hold. Admin owns staff handoffs and the retry record in its existing ticket and audit tables.

## Email campaigns module

The multi-campaign marketing system is spread across:

- **Schema** – `src/db/schema/campaigns.ts` (6 enums, 4 tables in `backoffice_db`).
- **Service** – `src/db/services/campaigns.ts` (CRUD, state transitions, filter evaluation, audience counting via `mythoria_db`).
- **Validation** – `src/lib/schemas/campaigns.ts` (Zod schemas for all campaign inputs).
- **API routes** – `src/app/api/email-campaigns/` (13 endpoints covering CRUD, lifecycle, sending, analytics).
- **Shared helpers** – `src/lib/api-helpers.ts` (auth + NE proxy), `src/lib/campaignClient.ts` (client SDK).
- **UI** – `src/app/email-marketing/page.tsx` (list), `src/app/email-campaigns/[id]/page.tsx` (detail), `src/components/email-campaigns/` (11 components).

When modifying campaigns, coordinate with `notification-engine` for dispatch changes and keep `docs/features/emailMarketing.md` up to date.

### Phase 3 migration artifacts

SQL migration scripts live in `scripts/`:

- `phase3-step3.1-migrate-templates.sql` – creates campaign records and assets from legacy Handlebars templates.
- `phase3-step3.2-migrate-lead-statuses.sql` – associates previously emailed leads as campaign recipients (requires `dblink`).

After Phase 3, marketing templates are stored in `backoffice_db` campaign assets; the legacy `.hbs` files in notification-engine have been deleted.

### Phase 4 test coverage

- `__tests__/db/services/campaigns.test.ts` validates campaign service CRUD, transitions, assets, and progress aggregation.
- `__tests__/api/email-campaigns.test.ts` validates campaign API route lifecycle, auth guards, and proxy behavior.

## Referral platform v1 (2026-09-09)

See the [referral implementation and operations guide](docs/referrals.md) for this service's responsibilities, updated contracts, configuration, schema ownership and validation. The feature is implemented locally; production migration, deployment and pilot activation require their separate rollout checkpoints.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Customer research surveys (2026-10-28)

See [../docs/SURVEYS.md](../docs/SURVEYS.md) and [docs/survey-analytics.md](docs/survey-analytics.md). Admin owns survey campaigns (`audience_source = 'survey_invitations'`), `survey_admin_roles` (`requireSurveyPermission` in `src/lib/surveys/permissions.ts`) and `admin_audit_events` (`logAdminAudit` in `src/lib/audit.ts`). Study/snapshot writes go through the WebApp internal command API (`src/services/surveys.ts`, OIDC `SURVEY_INTERNAL_AUDIENCE`); survey tables in `mythoria_db` are read-only here (`npm run sync-mythoria-db-schema`). Backoffice migration `0009_survey_campaigns_rbac_audit` must be applied (with authorization) before deploying this version.

Story Whisperer support operations resolve an interview to the owner's shared voice account through the WebApp. See [staff operations](docs/how-to/biographer-operations.md).

Premium story retries resume the original SGW run. Open published premium editions through the Admin reader. Eligible paid Lulu and assigned partner orders can use automatic release after approval or expiry. Partner automation defaults off and requires proof-inbox verification before activation. Staff shipments require explicit release on their ticket. See [print fulfillment operations](docs/print-fulfillment.md).

## Direct payments

`DIRECT_PAYMENTS_ENABLED` defaults to `false`. When enabled, legacy credit adjustments are retired; Revenue direct-payment operations proxy to the WebApp-owned ledger through its authenticated internal command API and record Admin audit events. Coordinate configuration and cutover with the [shared direct-payments guide](../docs/DIRECT_PAYMENTS.md). Local implementation does not authorize production migration, deployment or activation.

## Daily marketing reporting

The [daily job](docs/marketing-reporting.md) has its own image and runtime identity. When the CLI or its dependencies change, build the job from the same reviewed revision as Admin. Verify the execution and stored daily coverage separately from the dashboard health check. Keep raw customer and transaction identifiers out of reports and logs.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Local printer emails

South Spirit defaults to pickup. Other local printers default to shipping. Pickup drafts omit the customer’s address, phone, email and tax details. Changing the delivery method or message requires a fresh preview. The Gmail adapter adds the configured sender’s signature at send time.

Only an authenticated Admin can request urgent local dispatch during an active purchaser review. Require the current delivered proof, an inbox check, a fresh preview and a private reason of 10–500 characters. This exception bypasses only the wait for approval or expiry. Keep objections, delivery failures, payment, holds, cancellation, QA and supplier locks enforced. Never record purchaser consent or apply this exception to automatic dispatch or Lulu.

### Print ticket status after dispatch

WebApp calls the service-authenticated `POST /api/tickets/print-dispatched` with `ticketId` and `printRequestId` after confirming a local printer email or a production Lulu submission. Admin verifies the saved fulfillment and moves only a matching open print ticket to In Progress. Repeated callbacks leave the timestamp unchanged. Pending or uncertain attempts, rejected jobs and sandbox submissions do not advance the ticket. This update sends no customer notification. Deploy the Admin endpoint before the WebApp caller.
