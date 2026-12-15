# Email campaign management

_Last updated: 2026-12-15_

## Localized campaign templates (2026-12-15)

Run `npx tsx scripts/export-email-templates.ts ./campaign-templates` from Admin with a new output directory. The offline exporter validates and writes 12 JSON files. Each contains five editable assets with a language, subject, HTML and plain text. It never writes to campaign records or starts a send.

The source in `src/lib/campaigns/localized-assets.ts` covers gifts for leads, Christmas, couples, Father's Day, Book Day and unfinished drafts. Use the draft assets with `unfinished_story_drafts` and Book Day with the self-print flow that supplies both PDFs and the printer link. The survey source in `src/lib/surveys/campaign-assets.ts` provides invitations and reminders for each of C1, C2 and C3. Match the study cohort and review the reward conditions before reuse.

Use the Notification Engine version that supplies localized `privacyLink` and the full `physicalAddress` for every audience before publishing the exported assets. Check both email formats with the intended audience variables. Existing campaign records have independent saved copies. Preserve campaign history when creating new campaigns.

## Overview

The Email Campaigns feature replaces the legacy single-campaign email marketing system with a fully-fledged multi-campaign architecture. Admins can create, manage, and track multiple concurrent marketing email campaigns—each with its own audience targeting, locale-specific templates, lifecycle controls, and send progress.

Campaigns live in `backoffice_db` (owned by this service) and target audiences in `mythoria_db` (read-only). Actual email dispatch is handled by the Notification Engine, which the admin portal proxies through authenticated API routes.

---

## Concepts

### Campaign lifecycle

Every campaign passes through a well-defined state machine:

| State       | Description                                                          | Allowed transitions                       |
| ----------- | -------------------------------------------------------------------- | ----------------------------------------- |
| `draft`     | Being configured—assets and filters not finalized. Cannot be sent.   | `active`, `cancelled`                     |
| `active`    | Eligible for batch sending by the scheduler.                         | `paused`, `completed` (auto), `cancelled` |
| `paused`    | Temporarily halted; no batches sent.                                 | `active` (resume), `cancelled`            |
| `completed` | Auto-triggered when a batch returns 0 eligible recipients. Terminal. | —                                         |
| `cancelled` | Manually cancelled by admin. Terminal.                               | —                                         |

State transitions are validated server-side in `campaignService.transitionCampaignStatus()`. Invalid transitions return a `400` error.

### Audience source and filtering

Each campaign targets one of the following audience sources:

- **`users`** — registered authors in `mythoria_db.authors`
- **`leads`** — marketing leads in `mythoria_db.leads`
- **`both`** — union of both tables
- **`unfinished_story_drafts`** — opted-in authors with a draft or writing story last updated at least 24 hours ago. This source is fixed; filter trees, leads and attachments do not apply.

**Default suppression** (always enforced, cannot be removed):

| Audience | Rule                                                                                             | Rationale                              |
| -------- | ------------------------------------------------------------------------------------------------ | -------------------------------------- |
| Users    | `notificationPreference` must be in the campaign's allowed list (default: `news`, `inspiration`) | Respect user communication preferences |
| Leads    | `emailStatus != 'unsub'` AND `emailStatus != 'hard_bounce'`                                      | Global suppression list                |

**Filters** are stored as a JSONB tree on the campaign (`filter_tree` column) and built interactively in the admin UI. Example:

```json
{
  "logic": "and",
  "conditions": [
    { "field": "createdAt", "operator": "gte", "value": "2025-01-01T00:00:00Z" },
    { "field": "preferredLocale", "operator": "in", "value": ["pt-PT", "en-US"] }
  ]
}
```

#### Filterable fields

| Audience | Field                    | Operators                                      |
| -------- | ------------------------ | ---------------------------------------------- |
| Users    | `createdAt`              | `gt`, `gte`, `lt`, `lte`, `between`            |
| Users    | `lastLoginAt`            | `gt`, `gte`, `lt`, `lte`, `between`, `is_null` |
| Users    | `preferredLocale`        | `eq`, `in`, `not_in`                           |
| Users    | `notificationPreference` | `eq`, `in`, `not_in`                           |
| Users    | `gender`                 | `eq`, `in`                                     |
| Users    | `literaryAge`            | `eq`, `in`                                     |
| Leads    | `language`               | `eq`, `in`, `not_in`                           |
| Leads    | `emailStatus`            | `eq`, `in`, `not_in`                           |
| Leads    | `lastEmailSentAt`        | `gt`, `gte`, `lt`, `lte`, `between`, `is_null` |

### Attachments / Special offers

Campaigns can optionally attach generated files to every email. This is configured via two fields on the campaign:

| Field            | Type                      | Description                                                                                                                        |
| ---------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `attachmentType` | `none` \| `selfprint`     | `selfprint` generates a CMYK-ready interior + cover PDF per recipient and attaches them.                                           |
| `skipPrintQa`    | `boolean` (default false) | When true, bypasses the deterministic + multimodal QA review on PDF generation. Recommended for high-volume, low-stakes campaigns. |

**Self-print campaign constraints:**

- `audienceSource` cannot be `leads` (leads have no stories).
- Audience is automatically restricted to authors with at least one completed story. The most recently completed story per author is used.
- PDF generation calls `story-generation-workflow`'s `/internal/print/generate` synchronously per recipient. Use a low `dailySendLimit` (e.g. 200) and small batch size to account for the added latency.
- `attachmentContext` is persisted on `marketing_campaign_recipients` for audit and retry purposes.

The **Attachments** card in the campaign editor is only editable while the campaign is in `draft` status.

---

### Campaign assets (templates)

Each campaign has locale-specific assets—one per `(channel, language)` pair. Currently only the `email` channel is supported.

Each asset contains:

- **Subject** — Handlebars template for the email subject line
- **HTML body** — Handlebars HTML content
- **Text body** — Handlebars plaintext fallback

Assets are edited in-place (no versioning). A SHA-256 hash snapshot is stored per batch for audit purposes.

#### Available template variables

| Variable               | Description                     | Available for  |
| ---------------------- | ------------------------------- | -------------- |
| `{{name}}`             | Full name                       | Users + Leads  |
| `{{firstName}}`        | First name                      | Users + Leads  |
| `{{email}}`            | Email address                   | Users + Leads  |
| `{{trackingPixelUrl}}` | Open tracking pixel             | Leads          |
| `{{signUpLink}}`       | Sign-up CTA with tracking       | Leads          |
| `{{unsubscribeLink}}`  | One-click unsubscribe           | Users + Leads  |
| `{{homepageLink}}`     | Homepage with tracking          | Leads          |
| `{{termsLink}}`        | Terms and conditions            | Leads          |
| `{{physicalAddress}}`  | Company physical address        | Users + Leads  |
| `{{storyTitle}}`       | Title of attached story         | selfprint only |
| `{{storyId}}`          | ID of attached story            | selfprint only |
| `{{partnerPageUrl}}`   | Link to print-shop partner page | selfprint only |
| `{{printTips}}`        | Locale-aware print instructions | selfprint only |
| `{{attachmentLabels}}` | Array of attachment file labels | selfprint only |

### Batch sending and rate limiting

Global settings (owned by Notification Engine, editable from admin):

- `batchSize` — 10-500, default 100
- `sendWindowStart` / `sendWindowEnd` — time-of-day boundaries
- `timezone` — IANA timezone (default `Europe/Lisbon`)

Per-campaign optional `daily_send_limit` caps how many emails a single campaign sends per UTC day.

### Per-recipient tracking

The `marketing_campaign_recipients` table decouples campaign send status from the global lead `emailStatus`. This allows the same lead/user to be targeted by multiple campaigns independently. A unique constraint on `(campaign_id, recipient_id)` prevents duplicate sends.

---

## UI workflow

### Campaign list (`/email-marketing`)

1. **Status filter tabs** — Filter by Draft, Active, Paused, Completed, Cancelled, or show All.
2. **Campaign table** — Sortable columns: title, audience source, status, created date, and actions.
3. **Create button** — Opens a modal to specify title, description, audience source, notification preferences and daily send limit. Start/end dates are not asked here; set them on the campaign detail page while the campaign is a draft.
4. **Action buttons** — Per-row: Activate, Pause, Cancel, Duplicate, Delete (draft/cancelled only).
5. **Pagination** — Page-based navigation.
6. **Global settings panel** — Collapsible section showing batch size slider and current send window (proxied to Notification Engine).

### Campaign detail (`/email-campaigns/[id]`)

Accessible by clicking a campaign title or the edit action in the list.

**Sections:**

1. **Header** — Campaign title, status badge, lifecycle action buttons, and Duplicate.
2. **Metadata** (draft only) — Editable title, description, audience source, user notification preferences, daily limit, dates.
3. **Filter editor** — Interactive filter builder with field/operator/value selectors, add/remove conditions, and real-time audience count estimation.

- **Estimate Audience** uses the current draft filters and metadata, even before saving.
- A change badge appears next to the total after a second estimate to show the delta.

4. **Asset editor** — Locale tabs (en-US, pt-PT, es-ES, fr-FR, de-DE) with subject, HTML body, and text body editors. Includes a collapsible variables reference panel.

- **Generate Email Assets** (draft only) — Opens a modal to generate AI-powered email content. The admin provides the source locale, subject, body description, and selects a reference template. The system generates the source locale email body using AI, then translates to the selected target locales (all locales by default). Results are loaded into the asset editor for review before saving.

5. **Sample send** — Test a specific locale's asset by sending to an arbitrary email address with optional variable overrides.
6. **Progress** (active/paused/completed campaigns) — Stats grid (estimated audience, sent, remaining, failed, skipped), progress bar, and batch history table.

---

## Data model

All tables live in `backoffice_db` and are defined in `src/db/schema/campaigns.ts`.

### Tables

| Table                           | Purpose                                                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `marketing_campaigns`           | Campaign definitions with metadata, audience config, user notification preferences, filters, and lifecycle state |
| `marketing_campaign_assets`     | Per-locale email templates (subject, HTML, text) linked to a campaign                                            |
| `marketing_campaign_batches`    | Batch execution records with stats, timing, and asset snapshot hashes                                            |
| `marketing_campaign_recipients` | Per-recipient send records with delivery status, error tracking, and `attachment_context` JSONB for audit        |

### Enums

| Enum                        | Values                                                |
| --------------------------- | ----------------------------------------------------- |
| `campaign_status`           | `draft`, `active`, `paused`, `completed`, `cancelled` |
| `campaign_audience_source`  | `users`, `leads`, `both`                              |
| `campaign_attachment_type`  | `none`, `selfprint`                                   |
| `campaign_channel`          | `email`                                               |
| `campaign_batch_status`     | `queued`, `running`, `completed`, `failed`            |
| `campaign_recipient_status` | `queued`, `sent`, `failed`, `skipped`                 |
| `campaign_recipient_type`   | `user`, `lead`                                        |

---

## Backend and API touchpoints

### Campaign CRUD

| Method   | Path                                  | Description                                                 |
| -------- | ------------------------------------- | ----------------------------------------------------------- |
| `GET`    | `/api/email-campaigns`                | List campaigns. Query params: `page`, `limit`, `status`.    |
| `POST`   | `/api/email-campaigns`                | Create campaign (starts as `draft`).                        |
| `GET`    | `/api/email-campaigns/[id]`           | Campaign detail with assets.                                |
| `PATCH`  | `/api/email-campaigns/[id]`           | Update campaign metadata and/or upsert assets.              |
| `DELETE` | `/api/email-campaigns/[id]`           | Delete campaign (only `draft` or `cancelled`).              |
| `POST`   | `/api/email-campaigns/[id]/duplicate` | Duplicate a campaign into a new `draft` with copied assets. |

### Lifecycle transitions

| Method | Path                                 | Description                                           |
| ------ | ------------------------------------ | ----------------------------------------------------- |
| `POST` | `/api/email-campaigns/[id]/activate` | Transition: `draft`/`paused` -> `active`.             |
| `POST` | `/api/email-campaigns/[id]/pause`    | Transition: `active` -> `paused`.                     |
| `POST` | `/api/email-campaigns/[id]/cancel`   | Transition: `draft`/`active`/`paused` -> `cancelled`. |

### Sending

| Method | Path                                    | Description                                             |
| ------ | --------------------------------------- | ------------------------------------------------------- |
| `POST` | `/api/email-campaigns/[id]/send-batch`  | Trigger manual batch (proxied to Notification Engine).  |
| `POST` | `/api/email-campaigns/[id]/send-sample` | Send test email. Body: `{ locale, email, variables? }`. |

### Analytics

| Method | Path                                       | Description                                        |
| ------ | ------------------------------------------ | -------------------------------------------------- |
| `GET`  | `/api/email-campaigns/[id]/audience-count` | Estimated audience count based on current filters. |
| `GET`  | `/api/email-campaigns/[id]/progress`       | Sent/failed/skipped counts plus batch history.     |

### Global settings (existing)

| Method      | Path                         | Description                                                    |
| ----------- | ---------------------------- | -------------------------------------------------------------- |
| `GET/PATCH` | `/api/mail-marketing/config` | Notification Engine global settings (batch size, send window). |

### AI asset generation

| Method | Path                                              | Description                                                                                                          |
| ------ | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/email-campaigns/[id]/generate-assets`       | Trigger async AI email asset generation (proxied to SGW `POST /api/jobs/generate-email-assets`).                     |
| `GET`  | `/api/email-campaigns/[id]/generate-assets?jobId` | Poll async job status (proxied to SGW `GET /api/jobs/{jobId}`). Returns progress and generated assets on completion. |

**Generate assets request body:**

```json
{
  "sourceLocale": "en-US",
  "subject": "Your story awaits",
  "bodyDescription": "A warm welcome email for new leads...",
  "templateName": "default",
  "targetLocales": ["en-US", "pt-PT", "es-ES", "fr-FR", "de-DE"]
}
```

The admin proxy reads the selected HTML template from `src/templates/email/`, appends it to the payload, and forwards to SGW. The SGW creates an async job that:

1. Generates the source locale email (HTML body + text fallback) via AI using the reference template structure.
2. Translates the subject, HTML body, and text body to each remaining locale (`en-US`, `pt-PT`, `es-ES`, `fr-FR`, `de-DE`).
3. Returns all locale assets in the job result for the admin to review and save.

---

## Service layer

### `src/db/services/campaigns.ts`

The `campaignService` object provides all data-access methods:

| Method                                               | Description                                        |
| ---------------------------------------------------- | -------------------------------------------------- |
| `createCampaign(data, createdBy)`                    | Insert a new campaign with `draft` status.         |
| `getCampaign(id)`                                    | Fetch campaign with joined assets.                 |
| `listCampaigns(options)`                             | Paginated listing with optional status filter.     |
| `updateCampaign(id, data, updatedBy)`                | Update metadata and/or filter tree.                |
| `deleteCampaign(id)`                                 | Delete (only `draft`/`cancelled`).                 |
| `transitionCampaignStatus(id, newStatus, updatedBy)` | Validate and apply state transition.               |
| `upsertCampaignAsset(campaignId, asset)`             | Insert or update a locale-specific asset.          |
| `deleteCampaignAsset(assetId)`                       | Remove an asset.                                   |
| `getCampaignAssets(campaignId)`                      | List all assets for a campaign.                    |
| `createBatchRecord(campaignId, requestedBy)`         | Create a new batch execution record.               |
| `updateBatchRecord(id, data)`                        | Update batch status and stats.                     |
| `insertRecipientRecords(records)`                    | Bulk-insert per-recipient delivery records.        |
| `getCampaignProgress(campaignId)`                    | Aggregate sent/failed/skipped counts.              |
| `getBatchHistory(campaignId, limit)`                 | Fetch recent batch records.                        |
| `getDailySendCount(campaignId)`                      | Count today's sends (for daily limit enforcement). |
| `getEstimatedAudienceCount(campaign)`                | Evaluate filter tree against `mythoria_db` tables. |

### `src/lib/schemas/campaigns.ts`

Zod validation schemas for all campaign inputs:

- `createCampaignSchema` — title (required), description, audienceSource, dailySendLimit, startAt, endAt, attachmentType, skipPrintQa
- `updateCampaignSchema` — all fields optional; `skipPrintQa` is coerced to `false` when `attachmentType` is not `selfprint`
- `campaignAssetSchema` — channel, language, subject, htmlBody, textBody
- `sampleSendSchema` — locale, email, variables (optional JSON)
- `filterTreeSchema` — recursive AND/OR logic tree with conditions
- `paginationSchema` — page, limit with defaults

### `src/lib/campaignClient.ts`

Client-side SDK used by the admin UI. Provides typed methods for all campaign API calls, including:

- `generateAssets(id, data)` — Trigger AI email asset generation for a campaign.
- `getGenerateAssetsJobStatus(id, jobId)` — Poll the async generation job status.

### `src/lib/api-helpers.ts`

Shared utilities:

- `authenticateAdmin()` — NextAuth session + domain check
- `proxyToNotificationEngine(path, options)` — Authenticated proxy with API key

### `src/templates/email/`

Reference HTML email templates used by the AI asset generation feature. These are copied from `notification-engine/src/templates/` and serve as structural references for AI-generated emails.

| Template            | Description                                                                       |
| ------------------- | --------------------------------------------------------------------------------- |
| `template.html.hbs` | Default Mythoria email template (table-based, responsive, Spectral + Inter fonts) |

---

## Components

All campaign UI components are in `src/components/email-campaigns/`:

| Component              | Purpose                                                                                                                           |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `CampaignStatusBadge`  | Color-coded DaisyUI badge for campaign status                                                                                     |
| `CampaignListTable`    | Sortable campaign table with action buttons                                                                                       |
| `CreateCampaignModal`  | Modal form for creating new campaigns                                                                                             |
| `DeleteCampaignModal`  | Confirmation dialog for campaign deletion                                                                                         |
| `GlobalSettingsPanel`  | Batch size slider and send window display                                                                                         |
| `CampaignDetailHeader` | Title, status badge, and lifecycle action buttons                                                                                 |
| `CampaignFilterEditor` | Interactive filter builder with audience estimation                                                                               |
| `CampaignAssetEditor`  | Locale-tabbed template editor with variables panel                                                                                |
| `GenerateAssetsModal`  | AI-powered modal to generate email assets for all locales                                                                         |
| `VariablesPanel`       | Available Handlebars variable reference with copy-to-clipboard                                                                    |
| `SampleSendForm`       | Test send form with locale/email/variables inputs; shows Story ID field for selfprint campaigns to generate a real PDF attachment |
| `CampaignProgress`     | Stats grid, progress bar, and batch history                                                                                       |

---

## Compliance (GDPR / CAN-SPAM / Gmail FBL)

All campaign emails must include:

1. **One-click unsubscribe** — visible link in footer + `List-Unsubscribe` / `List-Unsubscribe-Post` headers.
2. **Physical postal address** — configurable company address in the email footer.
3. **Suppression enforcement** — checked before every send: lead global suppression (`unsub`, `hard_bounce`), user notification preferences, and per-campaign deduplication.
4. **Unsubscribe processing** — honored immediately; recipient suppressed before the next batch.
5. **Gmail Feedback Loop (FBL) header** — every campaign email includes a `Feedback-ID` header for spam-rate monitoring via [Gmail Postmaster Tools](https://support.google.com/mail/answer/6254652).

### Gmail Feedback-ID header

The `Feedback-ID` header is automatically injected by the Notification Engine on all campaign emails (including sample sends). It enables Google's Feedback Loop dashboard to surface per-campaign spam complaint rates.

**Header format:**

```
Feedback-ID: <CampaignHash>:<RecipientType>:mktg:<SenderId>
```

| Field           | Description                                                                                    | Example    |
| --------------- | ---------------------------------------------------------------------------------------------- | ---------- |
| `CampaignHash`  | First 8 hex characters of the SHA-256 hash of the campaign UUID. Unique per campaign.          | `a1b2c3d4` |
| `RecipientType` | `user` or `lead` — distinguishes audience segments in FBL reports.                             | `lead`     |
| `MailType`      | Fixed value `mktg` (marketing). Reserved for future expansion (e.g., `txn` for transactional). | `mktg`     |
| `SenderId`      | Consistent identifier from `GMAIL_FBL_SENDER_ID` env var (5–15 chars, default: `mythoria`).    | `mythoria` |

**Example:**

```
Feedback-ID: a1b2c3d4:lead:mktg:mythoria
```

**Prerequisites:**

- The sending domain must be DKIM-signed and verified in Gmail Postmaster Tools.
- SPF records must publish the sending IPs.
- Sending IPs must have valid PTR records resolving to a hostname (preferably one of the DKIM domains).
- FBL data is only generated for `@gmail.com` recipients and only when a given identifier appears in a sufficient volume of mail and distinct spam reports.

**Configuration:**

| Env var               | Required | Default    | Description                                      |
| --------------------- | -------- | ---------- | ------------------------------------------------ |
| `GMAIL_FBL_SENDER_ID` | No       | `mythoria` | Consistent 5–15 char sender ID for all campaigns |

---

## Relationship with legacy system

The legacy single-campaign system (`/api/mail-marketing/*`) remains operational for backward compatibility but is deprecated. The new campaign system operates independently:

- Legacy `mail_marketing_config` controls global send settings shared by both systems.
- Lead `emailStatus` continues to serve as a global indicator; the new `marketing_campaign_recipients` table tracks per-campaign delivery status separately.
- The `MAIL_MARKETING_TEMPLATE_ID` environment variable is deprecated. Template assets are now stored as campaign assets in `backoffice_db`.
- Cloud Scheduler should be updated to call `/internal/campaigns/send-batch` instead of `/internal/mail-marketing/send-batch`.

### Template migration (Phase 3)

Two legacy file-based Handlebars templates have been migrated into campaign assets:

| Campaign               | Status      | Audience | Locales                           | Original template                                |
| ---------------------- | ----------- | -------- | --------------------------------- | ------------------------------------------------ |
| Christmas 2025         | `completed` | users    | en-US, pt-PT, es-ES, fr-FR, de-DE | `christmas-2025.{html,subject,text}.hbs`         |
| Welcome Intro Mythoria | `paused`    | leads    | pt-PT                             | `welcome-intro-mythoria.{html,subject,text}.hbs` |

The original `.hbs` files have been deleted from `notification-engine/src/templates/email/`. Their content now lives in `marketing_campaign_assets` rows in `backoffice_db`.

### Lead status association (Phase 3)

Leads whose `emailStatus` was `sent`, `open`, or `click` (from the legacy single-campaign flow) have been retroactively associated with the "Welcome Intro Mythoria" campaign via `marketing_campaign_recipients` records with `status = 'sent'`. This preserves historical delivery tracking without mutating the leads table.

### Migration SQL scripts

Located in `scripts/`:

- `phase3-step3.1-migrate-templates.sql` -- Creates campaign records and inserts template assets into `backoffice_db`.
- `phase3-step3.2-migrate-lead-statuses.sql` -- Creates recipient records for leads already emailed by the legacy system (requires `dblink` extension).

## Notification Engine integration (Phase 2)

The Notification Engine handles the actual email dispatch for campaigns. The admin portal proxies batch and sample send requests to the engine through the campaign API routes.

### Campaign dispatch endpoints (Notification Engine)

| Method | Path                                  | Description                                                               |
| ------ | ------------------------------------- | ------------------------------------------------------------------------- |
| `POST` | `/internal/campaigns/send-batch`      | Scheduler target: round-robin batch dispatch across all active campaigns. |
| `POST` | `/internal/campaigns/:id/send-batch`  | Manual trigger for a single campaign's batch.                             |
| `POST` | `/internal/campaigns/:id/send-sample` | Send a test email for a campaign locale.                                  |

### Backoffice DB access

The Notification Engine connects to `backoffice_db` (3-connection pool) to:

- Read campaign definitions, filter trees, and assets.
- Write batch records (`marketing_campaign_batches`) and per-recipient delivery records (`marketing_campaign_recipients`).
- Auto-transition campaigns to `completed` when no eligible recipients remain.

### Filter evaluation

The Notification Engine's `campaignFilterEvaluator` translates the JSONB filter tree into SQL WHERE clauses executed against `mythoria_db`. It applies default suppression, deduplicates against existing recipients, and returns eligible audience rows with name, email, and locale information.

For `selfprint` campaigns the evaluator additionally:

- Requires at least one `completed` story per author (via SQL `EXISTS`).
- Returns the most recently completed `storyId` and `storyTitle` per recipient via a lateral join.

### Key source files (Notification Engine)

| File                                             | Purpose                                                                                            |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `src/db/backofficeConnection.ts`                 | Drizzle connection pool to `backoffice_db`                                                         |
| `src/db/backofficeSchema.ts`                     | Campaign table schema (mirror of admin schema)                                                     |
| `src/services/campaignFilterEvaluator.ts`        | Filter tree evaluation and audience resolution (incl. story-existence filter)                      |
| `src/services/campaignDispatch.ts`               | Core dispatch logic with round-robin, template rendering, compliance, and selfprint PDF attachment |
| `src/services/selfprintAttachment.ts`            | Calls SGW `/internal/print/generate` and returns CMYK PDF URLs for attachment                      |
| `src/services/storyPrintInstructions.helpers.ts` | Shared helpers: `resolveStorageAttachments`, `buildTemplateVariables` (print tips, labels)         |
| `src/routes/campaigns.ts`                        | Express routes mounted at `/internal/campaigns`                                                    |

---

## Related documentation

- [Leads and Email Marketing](leadsAndEmail.md) — lead lifecycle and legacy email controls
- [API Reference](../api-reference.md) — full route map
- [Architecture](../ARCHITECTURE.md) — database topology and service boundaries
- [Notification Engine AGENTS.md](../../../notification-engine/AGENTS.md) — dispatch service details

---

## Engagement and conversion reporting (2026-08-30)

Real campaign recipients now store `tracking_enabled_at`, first `opened_at`, and latest `clicked_at`. The Admin funnel reports unique opens, clicks, newly created accounts, and unique credit buyers. Every metric includes its explicit denominator; opens are labelled approximate; user-only campaigns show account conversion as not applicable.

Measured conversion uses a 30-day last-email-click recipient ID. Historical pre-tracking sends use a separately labelled normalized-email `last_send_30d` estimate and never receive retroactive open counts. Completed payment events are the authoritative purchase source.

Campaign activation freezes `audience_total_snapshot`. Progress is processed recipients divided by that snapshot, not sent divided by already-processed rows. For an older active campaign, run `npm run campaign:snapshot -- <campaign-id>` once after applying `scripts/email-campaign-engagement-migration.sql`.

Hard-bounced users and leads are excluded by default. Soft-bounced recipients remain eligible for a later campaign attempt.

## Survey campaigns (2026-10-28)

Customer-research survey campaigns reuse this module with `audience_source = 'survey_invitations'` plus `survey_study_id`, `survey_cohort_key` (C1-C3) and `survey_audience_mode` (`invite` | `reminder`). `audience_source` is a Postgres enum (`campaign_audience_source`), so adding the value needs a migration (`ALTER TYPE ... ADD VALUE`). The filter tree, attachments and the audience-source selector do not apply to these campaigns; the audience is the study cohort's invitation snapshot (resolved by notification-engine, estimated in Admin from the synced `survey_invitations` table). Campaigns are created from the study page (`/surveys/studies/[studyId]` > Create campaigns, `POST /api/admin/surveys/studies/[studyId]/create-campaigns`), never through the generic create endpoint. See `../../../docs/SURVEYS.md`.

**Template variables in the UI.** For survey campaigns the Template Variables panel next to the asset editor also lists `{{surveyLink}}` (tracked personal survey link), `{{surveyDeadline}}` (localized study close date), `{{surveyMinutes}}` (estimated minutes from the survey version), `{{rewardDeadline}}` (localized gift claim deadline, empty if none) and `{{privacyLink}}` (localized privacy policy URL). The Preview Email form shows a note that these are filled with sample values for sample sends; the survey link opens a sample page, not a real invitation.

**Asset validation.** When the campaign is a survey campaign, saving an asset (`PATCH /api/email-campaigns/[id]` with `assets`, handled by `campaignService.upsertCampaignAsset`) is rejected with HTTP 400 unless `htmlBody` references `surveyLink`, `unsubscribeLink` and `physicalAddress`, and `textBody` references `surveyLink` and `unsubscribeLink` (`{{var}}` or `{{{var}}}`, whitespace allowed). The response carries `error` (human-readable), `missing` (e.g. `htmlBody: {{surveyLink}}`) and `language`; the asset editor shows the message. The rule lives in `src/lib/surveys/asset-requirements.ts`. Regular campaigns are not affected.

**Start and end dates.** While a campaign is a draft, the detail page has `datetime-local` Start and End inputs (shown in the browser's local time, sent as ISO UTC; empty clears the date) saved with the other draft metadata. `createCampaignSchema` and `updateCampaignSchema` require `endAt` to be after `startAt` when both are set. For survey reminders the page shows a non-blocking warning when the start is before the sibling invite campaign's start (same study and cohort; `GET /api/email-campaigns/[id]` returns `surveyContext.siblingInviteStartAt` for reminders). There is no warning yet for an end date after the study close date.

Admin env: `SURVEY_INTERNAL_AUDIENCE` (OIDC audience of the WebApp survey command API) and the dev-only `SURVEY_IMPERSONATE_SERVICE_ACCOUNT`.

## Unfinished story reminder (2026-11-24)

Creating a campaign with `audience_source = 'unfinished_story_drafts'` creates it in `draft` status and seeds localized email assets for `en-US`, `pt-PT`, `es-ES`, `fr-FR` and `de-DE`. The only allowed preference is explicit `news`; the campaign uses the existing Admin activation flow and cannot be sent while it remains a draft. The audience is resolved by Notification Engine at each dispatch and again immediately before sending. It selects one specific story with status `draft` or `writing`, updated at least 24 hours earlier, and excludes generation states `queued`, `running` and `completed`. The same story ID is saved on the campaign recipient claim and used for the resume link and final eligibility check. Deleted/completed stories, closed accounts, non-subscribed or suppressed emails, and withdrawn `news` preference are excluded at send time.

The Notification Engine assigns a deterministic 10% holdout using `unfinished-story-reminder-v1` plus the internal author UUID. Holdout rows are persisted in `marketing_campaign_recipients` with `status = 'skipped'`; the same author remains in the same cohort across campaigns. Treatment and holdout claims retain `draft_story_id` for audit. This percentage and 24-hour age threshold are initial product settings and should be reviewed before activation. No customer was sent a message while implementing this path.

Apply the additive SQL in `scripts/unfinished-draft-reminder-audience-migration.sql` before deploying the Admin and Notification Engine readers. It adds the enum value and nullable `draft_story_id`. Activate the new audience after both deployments. Use the reviewed additive script. The schema generator also reported unrelated survey-schema drift. The shared database has yet to receive this migration.

Campaign activation and manual sends reject detected obsolete credit offers and top-up links, including while checkout is paused. Review every locale in a new draft before reuse. Existing completed campaigns and delivery snapshots preserve what was sent. The World Book Day sample seeds describe the free print-ready PDF. Campaign payer metrics use positive captured cash, exclude Stripe test evidence and retain the historical `creditBuyers` field as a compatibility alias for `payingCustomers`.
