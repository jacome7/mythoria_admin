# Print fulfillment operations

For the manager's step-by-step procedure, field requirements and recovery paths, see [Submit a physical book to Lulu](how-to/submit-a-lulu-print-order.md). See also the [manager experience review](lulu-manager-experience.md).

Updated 2026-12-16.

## Customer payment and faster delivery

In **Customer tickets** and **Print orders**, expand **Customer paid** to see the breakdown. The ticket also shows it below the order controls. The orange lightning badge marks a purchased **Faster delivery** upgrade, independent of ticket priority and supplier quotes.

The Admin session reads linked purchases in one batch per page. The December 2026 euro tariff in `src/services/ticket-print-purchases.ts` follows the WebApp direct payment catalogue. Extra chapters above four apply to each A5 copy. The delivery supplement applies once. Only show itemized amounts when they match the recorded payment total. Keep Stripe refunds separate and historical credits in their original units. Staff orders and proofs have no customer payment.

See [automatic release for paid Lulu orders](#automatic-release-for-paid-lulu-orders) for the Phase 4 workflow.

### Order entry and delivery

Use **Order a printed copy** on a published story or **Upgrade this print ticket** on the original legacy ticket. For a gift, the purchaser reviews the proof and the ship-to recipient receives the parcel. Staff can reuse destinations saved under their own Admin login. Apply the [staff destination migration](../scripts/staff-print-destinations-migration.sql) to the Admin backoffice database before using the address book. Saved destinations omit tax IDs. Removing an address leaves existing orders intact.

If a create response is lost, reopen the form in the same browser and check the previous request. Review any possible matches before creating a separate shipment. On a held ticket compare the entered and suggested fields, confirm the correction and save it. Clearing the hold queues a replacement proof and quote.

Open **Tickets > Print orders** to work through linked orders and legacy tickets. Search by title or order reference, then select a purpose or next action to narrow the results. Next-action counts reflect the current title/reference and purpose filters across all pages. A row opens the original ticket. Expand **Order states** to see the support ticket, fulfillment, and supplier statuses behind the displayed next action. The queue uses saved summaries. Open the ticket to review proofs or perform supplier actions. Use **Assign to me** on an unassigned ticket to take ownership, and **Release ownership** to return your ticket to **Unassigned**.

**Tickets > Print settings** exposes the WebApp-owned default provider and per-copy landed EUR ceiling. The initial provider is **None / manual**, and changes apply to future orders. Set Admin `PRINT_INTERNAL_AUDIENCE` to the exact same OIDC audience as the WebApp setting, and set `WEBAPP_URL` to the WebApp base URL. WebApp `PRINT_ADMIN_SERVICE_ACCOUNT` must equal the email of the Admin runtime identity that signs the ID token. Configure the audience on the Admin runtime before switching WebApp checkout to paid print fulfillment. Cloud Build preserves the runtime value. Configure the WebApp scheduler, private proof bucket and vendor prerequisites before enabling checkout or Lulu. [Shared rollout runbook](https://github.com/jacome7/Mythoria-webapp/blob/master/docs/PRINT_FULFILLMENT.md)

Cloud Run uses the configured public Admin origin (`NEXTAUTH_URL` or `AUTH_URL`) to check browser requests for print settings, proof preparation, and dispatch. Keep that setting aligned with the Admin URL used by staff.

For local Admin-to-WebApp calls, set `PRINT_IMPERSONATE_SERVICE_ACCOUNT` to the same identity as WebApp `PRINT_ADMIN_SERVICE_ACCOUNT`. Local application default credentials need `iam.serviceAccounts.getOpenIdToken` for that identity. The override applies only in development and preserves the configured audience and Admin session checks.

The EUR print catalogue is visible under **Revenue → Direct payments**. A5 hardcover requires Lulu as the default and a configured A5 product. Square checkout requires physical proof approval. **None / manual** prepares orders for a print partner and accepts manual approval or a Lulu approval for the current environment. **Lulu** prepares a validated supplier quote and requires approval for its environment. The Admin audit log records the actor, outcome, and before-and-after values for successful settings changes.

New paid print tickets retain their print request ID. On the ticket, staff can select a provider, prepare or revise proof, inspect the current proof, put the order on hold, clear a hold, and refresh fulfillment. For A5 and Square, Lulu submission requires both proof files to pass QA and supplier validation and have a matching quote. Paid proofs require confirmed email delivery. For a manual release, the manager checks the inbox and confirms the displayed total. For enrolled Lulu orders, the worker handles release. If a legacy proof needs confirmed validation, use **Prepare proof and quote**. Review supplier shipping and delivery status in the fulfillment panel.

Paid Faster delivery tickets show the customer’s selection, the recorded add-on charge for the entire order, and the required Lulu `GROUND` service. Keep the order with Lulu and refresh the quote if needed. If Lulu cannot quote `GROUND`, resolve the issue before release. Proof review and the landed-cost limit still apply. The customer checkout add-on is managed in the [WebApp EUR catalogue](../../docs/DIRECT_PAYMENTS.md#operating-contract).

For other ready Lulu tickets with editable shipping, compare the cheapest tracked service with the fastest service for which Lulu provides arrival dates. Both amounts include tax and cover the full shipment. The supplier expense is paid by Mythoria. Saving a choice updates the quote. The separate release button places the supplier order when staff release is required. See the [manager walkthrough](how-to/submit-a-lulu-print-order.md#5-review-the-files-and-customer-reply).

The fulfillment view shows the shipping snapshot for the paid order. For a held and unsubmitted order, staff can enter a shipping correction explicitly confirmed by the customer. Saving the correction retains the hold and invalidates the prior proof and quote. Fulfillment sends the order confirmation with the proof and suppresses generic ticket-created and ticket-status emails for linked paid orders.

On 2026-12-15, Print Request Details added the book summary, current action and version-specific layout review. Findings that block printing appear before warnings. Use **View page** to inspect the affected proof pages. **Fix automatically** is available when a different correction is possible. For an eligible A5 proof with unverified chapter text, use **Recheck current proof** to verify the existing PDF against its manuscript. If chapter text is still missing, correct the source and use **Revise proof** to produce new files. Critical defects block release. After the critical findings clear, an authorized Admin can **Accept current layout** for eligible warnings, including a font-size difference that leaves the text readable. Acceptance records the manager, date and current proof files. A revised proof starts a new purchaser review period after confirmed delivery. Review the technical findings under **Details**.

For eligible chapter text verification failures, an authorized Admin can visually compare each complete affected chapter with the manuscript and confirm that all chapter text is present and readable. Enter the private justification (1–1,000 characters) and choose **Force accept layout**. This exception is available only when WebApp reports `canForceAcceptLayout` for the displayed proof and the chapter text verification failure is the only type of critical finding. The mandatory Admin audit records the authenticated actor, proof version and identity, confirmation and justification. The accepted proof retains the verification findings and the visual review evidence. Preparation resumes, and customer orders receive their proof email after the remaining checks pass. The usual purchaser review and fulfillment safeguards apply. Revising the proof requires a fresh visual review of any eligible failure.

For partner orders, choose **Save printer**, select pickup or shipping and edit the subject and body. South Spirit defaults to pickup. Other local printers default to shipping. Pickup drafts omit the customer’s address, phone, email and tax details. Changing the delivery method or message requires a fresh preview. The Gmail adapter adds the configured sender’s signature at send time. Choose **Preview printer email** to inspect the recipient, print specifications, shipping information and the exact PDFs. Depending on size, the email includes attachments or private download links. For standard paid orders, wait for online approval or the review deadline. To release early, check the inbox and proof, enter the reason and choose **Send urgent print request**. Only an authenticated Admin can request urgent local dispatch during an active purchaser review. Require the current delivered proof, an inbox check, a fresh preview and a private reason of 10–500 characters. This exception bypasses only the wait for approval or expiry. Keep objections, delivery failures, payment, holds, cancellation, QA and supplier locks enforced. Never record purchaser consent or apply this exception to automatic dispatch or Lulu. Check the reply inbox before choosing **Send print request**. WebApp rechecks payment, holds, the selected printer and proof before reserving dispatch. Faster delivery requires Lulu Ground.

Use **Verify printer email** if the result is uncertain. Check the delivery record and confirm with the printer before recording evidence that a send did not happen. **Return to manual release** makes the order eligible for a new staff send after a fresh preview and inbox check. It does not send an email.

**Cancel before printing** is the last control in Print Request Details when cancellation is available. Expand it to see the refund warning and enter a reason. **Cancel order before printing** submits the cancellation. Completed cancellations and refund outcomes remain visible on the ticket.

**Automatically email assigned print partners for eligible paid orders** is a separate setting that starts off. It can release existing eligible orders as well as future orders. Before enabling it, check the shown eligible count and verify that support inbox intake is processing purchaser objections and holds. The WebApp worker checks the linked ticket and the same release requirements as manual dispatch. Staff proofs and Admin orders still require staff release. Automatic Lulu and partner release use their own settings.

On an active unlinked legacy ticket, choose **Upgrade this print ticket** to keep the original ticket. Compare existing paid tickets for the story. Open the paid ticket if it covers this request, or choose **Confirm separate shipment on this ticket** when needed. Historical legacy sends stay visible for follow-up. If a historical send is uncertain, verify its outcome before arranging another shipment. Reopening the original ticket can recover an interrupted upgrade.

Paid checkout creates the linked ticket at `POST /api/tickets/paid-print` using the Admin API key and `orderDetails.fulfillmentVersion: 1`. Admin returns the ticket ID and matching print request ID before WebApp completes its checkout. Ticket creation deduplicates linked requests using a transaction-scoped lock in `backoffice_db`. The legacy `/api/tickets` endpoint still accepts unversioned callers. Upgrade those tickets before dispatch. The fulfillment data remains in the WebApp-owned `mythoria_db`. Admin audits fulfillment commands. WebApp persists its printer dispatch state and Notification Engine records provider delivery.

## Premium square hardcover

If generation stopped before publication, use the story workflow retry action in Admin. For a premium story, Admin sends an authenticated request to SGW to resume the original run and records the attempt. This retains its revision, completed illustration stages and original charge. After publication, use the correction process below.

Open **Read Premium Edition** on a published story to inspect its verified cover, numbered pages, back cover and selectable text. Opening and closing pages with preview artwork also offer **Preview Page Artwork**. The reader and its images require the Admin session and use the current manifest’s pinned revision.

Choose **Order a printed copy** and **One staff proof** on the published story. Select the staff destination and create the ticket. A repeat for the same premium story and revision opens the existing ticket. It prepares one square hardcover with no customer charge or email. For a manual printer, review both PDFs from the ticket then choose the printer and confirm **Send print request**. For Lulu, review the validated files and quote and confirm the landed total to **Submit one proof to Lulu**. A positive per-copy limit applies to Lulu. The chosen supplier receives the proof only after explicit release from the ticket.

The ticket displays any WebApp-provided reason that square Lulu fulfillment is blocked. While blocked, Lulu preparation and release are disabled. Staff can use manual printer preparation for orders eligible for manual dispatch. The WebApp enforces eligibility again for direct requests and release, including when the ticket view was loaded before eligibility changed.

For a manual release on a paid square ticket, confirm the purchaser received the current proof and check the reply inbox. The shipping draft includes the frozen address and quantity with the exact proof files. For Lulu, also verify tracked shipping and the landed quote against the per-copy limit, then enter the total and use **Release square order to Lulu**. The server verifies the proof version, supplier validation and refreshed quote before creating the job. Changing the provider versions the proof but retains the ticket’s edition.

Place the order on hold before a correction. After the corrected direct successor is published, enter its revision ID and the reason under **Bind published correction**. The ticket keeps its hold. Clearing it queues the new proof, quote and customer email. Review the new proof and check the inbox again before release. The audit records the operator, predecessor, successor and reason. For an uncertain or submitted job, use **Refresh order** and reconcile its supplier references before handling cancellation or replacement.

## Lulu payment, delivery and support

The ticket shows the current quote, Lulu job ID, supplier status and available tracking data. Use **Refresh order** to read the order again from Lulu. Resolve unpaid jobs in the Lulu Developer Portal. After checking supplier records, record cancellation, replacement, supplier credit and any separate Mythoria customer refund in the ticket.

## Saved staff destinations

Under **Delivery address source**, choose **Saved staff destination**, **Confirmed customer address**, or **Someone else**. Confirm the recipient before using the customer's address for a shipment. The form shows the purchaser and proof reviewer separately from the ship-to contact. Choose **Add a staff destination**, enter its contact and address, then select **Save staff destination** to reuse it on later orders. **Remove saved destination** removes it from your address book. The order keeps the shipping details captured at creation.

Saved staff destinations live in `backoffice_db` and are scoped to the signed-in staff account. The save and remove audit records contain the destination reference and actor. A Lulu shipment that requires a tax ID collects it for the individual order after the saved destination is selected. The address book stores the delivery contact and address.

Before deploying this version, use the approved backoffice connection and run `npm run db:migrate:staff-print-destinations` from the Admin checkout. The command runs the additive, standalone SQL checked into `scripts/staff-print-destinations-migration.sql`. The repo ignores `drizzle/` and its local migration journal. Generating against the existing local snapshot also picked up unfinished-draft campaign changes, so this command applies only the saved destinations table and indexes. Fresh development databases need the base Admin schema before using the feature.

The shipping forms use localized country names and subdivision names for the active Lulu markets that require them. Additional destinations with a carrier subdivision requirement accept their short code. Subdivision labels come from [Unicode CLDR 48](https://github.com/unicode-org/cldr/tree/release-48/common/subdivisions).

## Printing costs

Open **Printing costs** under **Financials**. The range selector offers Last 7 days, Last 30 days, Last 90 days and Forever. The chart uses Lulu's job date in UTC and the request table uses the date the print request was placed. Forever uses monthly chart buckets. A request can fall into a different period from its supplier cost.

The table shows Lulu's tax-exclusive total in the original currency and its EUR equivalent when available. Requests handled by other providers have an untracked cost. The homepage **Revenue vs costs** chart subtracts the same recorded EUR totals and AI costs from revenue. Pending prices and conversions are flagged in the charts. A priced job can appear in the total while Lulu is awaiting payment.

The WebApp owns price capture, conversion and backfill. Apply its additive cost migration, `0055_print_fulfillment_costs`, before rolling out these Admin routes. See [the shared rollout runbook](https://github.com/jacome7/Mythoria-webapp/blob/master/docs/PRINT_FULFILLMENT.md).

## Admin print order entry and lifecycle controls

- On a published story, **Order a printed copy** offers **One staff proof** and **Print and ship** for 1–10 copies. The form selects the eligible format and shows links to any existing paid tickets. **Download print PDFs** is available separately.
- If creation times out, select **Check previous request** or reopen the form after reloading. The browser retains the request reference, and the print service uses it to recover the same order and ticket. When a similar shipment already exists, open its ticket or explicitly choose **Create a separate shipment**.
- On an active unlinked legacy ticket, **Upgrade this print ticket** prepares the selected format and delivery details and attaches the order to that ticket via `POST /api/tickets/admin-print`.
- **In-Ticket Operations (`PrintFulfillment`)**: Supports immediate proof/quote preparation (`runImmediately: true` with 4-second polling while active), proof cover-dimension and normalized page-count display, quote cost breakdowns, structured tracking URLs and carrier IDs, `UNPAID` / `PRODUCTION_DELAYED` / `uncertain` operational alerts, and **Cancel Lulu job** (requires an audit reason).
- **Printing Costs (`/printing-costs`)**: Displays `Quoted (incl. tax)` alongside `Cost excl. tax` and badged vendor statuses.

## Automatic release for paid Lulu orders

The customer pays Mythoria in euros at checkout. Mythoria pays Lulu for manufacturing and shipping. Before enabling automatic release, add the business payment method under **Profile > Payments & Billing Data** on the Lulu account used by the production API. Saving a card enables Auto Pay for API orders across that account. For the shortest lead time, check whether scheduled batch payments are active. [Lulu Auto Pay](https://help.api.lulu.com/en/support/solutions/articles/64000293838-how-do-i-set-up-automatic-payment-fulfillment-for-my-api-orders-) and [batch payments](https://help.api.lulu.com/en/support/solutions/articles/64000311553-how-do-i-set-up-scheduled-batch-payments-).

1. In **Tickets > Print fulfillment settings**, choose **Lulu**, set the maximum landed cost per copy and choose the review period (default 24 elapsed hours). Choosing Lulu selects **Automatically send eligible paid orders to Lulu**. Save to apply it to future customer orders. You can explicitly pause automatic release. The separate partner email setting controls local dispatch, including eligible orders assigned before the setting was enabled. It starts off. Verify inbox processing and check the displayed backlog count before enabling it.
2. The purchaser receives the order receipt. The separate proof email starts the review period for the exact files. Approval on the signed-in order page makes an eligible job ready for the worker. Otherwise the worker picks it up after the deadline if the purchaser has reported no problem. A revised proof starts a new review period. Visiting an email link only opens the order.
3. Use **Needs attention** for objections, address discrepancies, cost overruns, changes to a selected upgrade and uncertain submissions. The worker can refresh the default tracked shipping quote within the configured ceiling. Routine proof review, payment in progress, printing and shipment are progress updates. If a customer reports a problem after release, check the existing job promptly. Mark the feedback reviewed after contacting the printer. For a disputed current proof, resolve the issue and prepare the corrected version for review.
4. A new unpaid job normally awaits Lulu Auto Pay. If payment fails, or the job still shows unpaid one day after creation, check that same job and the saved payment method in Lulu. An unpaid job with no creation time also surfaces for review. Recover existing jobs by their supplier references. Turning off automatic release stops new automatic reservations. Check already submitted jobs separately.

Release sequence: deploy the compatible receipt and proof endpoints in Notification Engine, apply the WebApp-owned print review migration before starting either frontend against the new schema, release WebApp and Admin, and verify scheduler reconciliation. Activate the supplier payment method and Admin setting as separate operational steps. Use a synthetic paid order with mocked supplier and payment outcomes to check the release path before enabling production traffic.

### Print ticket status after dispatch

WebApp calls the service-authenticated `POST /api/tickets/print-dispatched` with `ticketId` and `printRequestId` after confirming a local printer email or a production Lulu submission. Admin verifies the saved fulfillment and moves only a matching open print ticket to In Progress. Repeated callbacks leave the timestamp unchanged. Pending or uncertain attempts, rejected jobs and sandbox submissions do not advance the ticket. This update sends no customer notification. Deploy the Admin endpoint before the WebApp caller.

Hardcover availability and Faster delivery are independently configurable for new eligible orders. The WebApp manages the prices. Existing paid orders retain their accepted choices and use the exact payment linked to the print request. The Admin ticket shows its total, euro balance applied and Stripe amount when present. A supplier account credit is evidence from the printer and is separate from the purchaser's balance and refund.

## Linked print ticket workspace (2026-12-15)

Open a linked print ticket to see the book, ticket controls and owner above fulfillment progress. The highlighted step describes the current order. Closing a support ticket does not mark a shipment delivered. Unlinked legacy requests keep their conversion controls.

Read active holds and purchaser reports first. Mark feedback reviewed acknowledges one report. Use Revise proof for a new version when available. Confirm Clear hold only after resolving the underlying problem. This resumes preparation or review without recording approval. Expand Printer & fulfillment for assignment and local email controls. On eligible holds, Edit address opens the correction form. A supplier address suggestion opens it automatically. Expand Order total for the payment split and Details for service status, IDs and proof diagnostics.

Activity combines available proof, feedback, cancellation and supplier timestamps with ticket comments, newest first. Add internal note uses the internal comment flag and skips customer notification. Post customer comment asks for confirmation because it can notify the customer. Earlier proof files and a complete audit trail are outside this view.

### Missing PDF previews (2026-12-15)

If signing fails, Admin still shows the order, any available PDF and all QA findings. Use **Retry PDF previews** to reload the current order without revising or dispatching it. Review both PDFs before releasing an order. This warning does not clear holds or authorize release.
