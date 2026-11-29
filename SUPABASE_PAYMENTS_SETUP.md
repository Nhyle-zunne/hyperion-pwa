# Hyperion website payments: current flow and historical recovery

As of November 27, 2026, new website purchases use **QR Ph or MariBank InstaPay bank transfer** and manual administrator verification. There is **no new hosted PayMongo checkout**. The Android app continues to use Google Play Billing independently.

## Current customer checkout

1. Sign in with Google and select the desired tracks and duration in the Bond Store.
2. Press **CHECKOUT**. Opening the selected QR checkout automatically creates or reuses one unpaid, pending-verification request with a server-verified total and request ID. Scan/save the official QR Ph image or copy the MariBank details and transfer the exact amount. For bank transfers, **use InstaPay, never PESONet** for faster confirmation. If you already transferred money, do not pay again.
3. After paying, tap **SUBMIT PAYMENT PROOF**, confirm that you have paid, and send the receipt and the Google email linked to your Hyperion account in Messenger. This action only opens Messenger; **it does not create another request**. The button is one-time per request in the same browser, including after a reload. The pending-request view keeps an **OPEN MESSENGER** link if proof still needs sending. Pending requests appear in Bond Store, My licenses and Orders & payment history. Approval changes the status to **APPROVED** and activates the verified license.
4. An administrator matches the receipt in Messenger and independently verifies the actual incoming bank transfer before clicking **Approve & unlock** once. The server records the internal proof-received stage and completes the verified license grant; no separate admin click is needed. A claim or screenshot alone is not proof of payment. Allow **24–48 hours** for activation, then contact the Hyperion Facebook page if a follow-up is needed.

The official QR asset is `public/qr-ph.png` (served as `/qr-ph.png`); the copyable receiving-account details are in `src/lib/manualQrCheckout.ts`, displayed by `src/screens/AdminQrCheckoutScreen.tsx`. Verify the receiving account before making changes. `create-manual-checkout-claim` records text-only, unpaid checkout intent in `manual_checkout_claims` (maximum three distinct open carts per account, 72-hour awaiting-proof expiry). `create_manual_checkout_claim_unique_tracks` prevents open requests for overlapping tracks even across different durations or carts. No screenshot is uploaded to Supabase; it stays in Messenger. `admin-payment-review` lists claims and preserved historical orders in the same Active/Pending/Failed/Expired tabs without duplicate manual orders. The service-role-only `review_manual_checkout_claim` SQL function grants verified multi-track subscriptions/lifetime access atomically. The older `submit-manual-payment` endpoint stays disabled for new submissions. The mere creation of a claim **does not** create a paid order or grant a license.

Customers may use **CANCEL PURCHASE** on an unverified `awaiting_proof` request from the pending notice. This calls the authenticated `cancel-manual-checkout-claim` function, which invokes the service-role-only `cancel_manual_checkout_claim` SQL function. It locks the owner account, checks request ownership and the proof-review state, and preserves a `cancelled` entry in history while freeing the tracks for a future checkout. Cancellation is blocked after an administrator records receipt proof, after expiry, or after approval/rejection. Cancelling a request **never reverses a bank transfer or refunds money**. Deploy the `20261127172630_customer_cancel_manual_checkout_claim.sql` migration before the new Edge function, redeploy `admin-payment-review` to display cancelled records to administrators, then publish the PWA. A Cloudflare-only deployment does not apply Supabase migrations or functions.

**SWITCH REVIEWER DURATION** is available only while the claim is still unverified and unpaid. The customer selects a new Weekly, Monthly, Yearly, or Lifetime term for each track, confirms that no money has been sent, and withdraws the old request before opening a new QR checkout with the updated price. The old claim remains in history as `cancelled`; the new request is created automatically when the replacement checkout opens. On Checkout, tracks already tied to a pending claim are excluded from the new basket so customers can purchase a different track without duplicate payment prompts. Requests already under administrator review cannot be changed.

**Deployment order matters:** for this update temporarily pause new website checkout during the backend cutover, apply `20261127164617_prevent_overlapping_manual_checkout_claims.sql`, deploy the updated `create-manual-checkout-claim` function with JWT verification enabled, and only then publish the Cloudflare PWA and restore checkout after verification. The old Edge function still calls the earlier permissive RPC until it is updated. The earlier migration `20261125013418_manual_checkout_claims.sql` and supporting functions must already be deployed. Cloudflare deployment alone does not apply Supabase migrations or functions. Before enabling public checkout, verify authenticated claim creation, idempotent repeat click, duplicate-track prevention, single-click admin approval after independent bank verification, purchased subscription/lifetime license lookup and unchanged historical PayMongo/Play access against a controlled test account. Never make a real payment as part of CI.

## Historical hosted purchases: preserve all records and entitlements

**Do not delete, rewrite, or revoke any verified historical provider order, entitlement, refund, audit event, account link, or payment reference as part of checkout retirement.** Historical paid website subscriptions and Lifetime Access keep their original product, account ownership, term, grant, and expiry. The retiring `create-checkout` and `create-lifetime-checkout` endpoints must not create new hosted sessions; the latter still supports authenticated cancellation of an already-open Lifetime session.

Historical recovery must remain operational until all pending transactions and reconciliation needs are resolved:

- `verify-checkout`, `verify-lifetime-checkout` — authenticated direct provider verification, including delayed/missed webhooks.
- `cancel-checkout`, `create-lifetime-checkout` (`cancel` action) — safe expiration/cancellation of already-open sessions. Never mark paid/processing payments cancelled.
- `paymongo-webhook`, `_shared/paymongoLifetime.ts`, `finalize_paymongo_checkout` — signed paid/refund events, idempotent entitlement grants, and refund handling.
- `orders`, `checkout_batches`, `lifetime_orders`, `entitlements`, `lifetime_entitlements`, and `paymongo_reconciliation_alerts`, plus their migrations and RLS — historical record and audit integrity.
- `Orders & Payment History` and account screens — read-only history, pending verification, and safe cancellation remain accessible to original owners.

The PWA checks historical orders when the owner selects **Refresh status** or returns from an earlier checkout link. Visiting the account, basket, or order history does not poll PayMongo. Migration `20261129082051_retire_legacy_paymongo_schedule.sql` deactivates the old five-minute regular-checkout sweep when there are no pending PayMongo timed orders or batches. It retains the job definition and leaves pending Lifetime payments available for on-demand verification and cancellation.

The existing private Supabase provider API secret, matching live/test webhook signing secrets, and `PAYMONGO_EXPECT_LIVEMODE` must remain configured **for historical verification and refunds only**, never in frontend code. Do not remove the webhook endpoint, secrets, tables, columns, or verification functions without a separately approved migration and confirmed settlement/reconciliation of all pending orders. `PAYMONGO_CHECKOUT_ENABLED` must stay disabled. Never reenable new-session creation; the source code has intentionally retired it.

## Historical payment not yet activated

1. **Do not ask the customer to pay twice, and never manually approve a historical hosted order.** Only a valid signed webhook or direct authenticated provider verification can grant that purchase.
2. Ask the original account owner to open Orders & Payment History and select **Refresh status**. Pending Lifetime Access can also be checked/cancelled from Account.
3. In the provider dashboard, inspect the historical transaction and signed webhook delivery to `/functions/v1/paymongo-webhook` in the correct test/live mode. Signature validation must remain enabled.
4. Compare the checkout session, reference, currency, amount, paid state, payment ID, and account/track metadata with the stored order. For a distinct second paid payment ID, investigate `paymongo_reconciliation_alerts` and determine whether a provider refund is required; **never grant an extra license merely because of a duplicate charge.**
5. Preserve the original record and audit trail when escalating a mismatch or refund. Do not treat a browser redirect or screenshot as proof of historical provider payment.

The transaction finalizer serializes provider payment IDs to prevent two orders from claiming the same payment. Repeated verification/webhook delivery must not extend an already-granted license. The historical price/term tables and migration `20261113115708_accept_updated_paymongo_prices.sql` must remain for validating old purchases. Supabase `schema.sql` is an older snapshot; ordered `supabase/migrations/` files remain the database source of truth.

## Administrator and verification safeguards

- Set administrator access only through the approved authenticated role configuration; do not expose `SUPABASE_SERVICE_ROLE_KEY`, provider secrets, or webhook secrets in the PWA, Android app, or `VITE_` environment variables.
- Verify the actual receiving transaction for new manual orders before approving a license. Reviewers cannot infer payment completion solely from Messenger proof.
- Keep signed webhook verification and mode checks for historical payments. Provider responses are checked for exact account/order/session identity, amount, and currency.
- Automated tests include `node scripts/tests/paymongo-verification-test.mjs`, the isolated synthetic PostgreSQL test `scripts/tests/paymongo-reconciliation-pg-test.mjs`, and `npm run test:security`. No real payment should be made as part of ordinary CI checks.
- Android purchases, billing, restore, and refund procedures continue to use Google Play and must remain unchanged by website payment retirement.

Historical setup instructions for creating new PayMongo checkouts were intentionally retired. Earlier revisions remain available in git history for auditing, not for reactivation.
