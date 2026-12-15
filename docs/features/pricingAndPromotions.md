# Euro pricing and promotion codes

Open **Financials > Direct payments** to review WebApp's VAT-inclusive EUR catalogue. It includes additional print copies, extra chapters and Faster delivery. See the [direct payments runbook](../../../docs/DIRECT_PAYMENTS.md).

## Customer balances

Open **Users > Customer > Add balance**, or look up the verified author on **Direct payments**. Review the customer name and email, current balance and projected balance, then confirm the amount. An authenticated operator can grant €0.01 to €1,000.00. The selected reason and internal notes stay in the Admin audit log. Recovery verifies the original request and uses the confirmed journal entry to recover its notification, including while new grants are paused.

If the grant is unconfirmed, reopen it in the same browser tab and select **Verify and recover grant**. The tab keeps the exact author, cents, reason and UUID across page navigation and reloads. If the tab is lost, use the audit UUID for an exact grant status lookup before a new request. An email or balance refresh failure does not invalidate a confirmed grant. Ask for the payment order and reconcile the external receipt before refunding it. Use the matched order's refund action.

## Euro offers and historical records

**Financials > Promotion codes** shows euro offer amounts, historical records and the amount delivered for each redemption. The new form saves euro cents, validity dates and redemption limits. A new code starts disabled. Confirm activation separately when its offer is approved. Suspend or enable an existing code with an internal reason. Legacy amounts and their redemption records remain available. History fields from legacy API responses remain in credits.

The old pricing and service price editors lead to Direct payments. Authenticated historical reads remain available. Retired credit writes return HTTP 410. The audited euro configuration uses `POST /api/admin/promotion-codes/euro`. MCP exposes code details as read-only data.
