# Credit payments and application review

Deployment order: apply `ap-credit-payments.sql`, `ap-credit-corrections.sql` and
`ap-credit-withdrawals.sql` in Supabase, then serve the corresponding app
assets. Verify the published assets before running
`ap-credit-payments-enable.sql` to turn on the scoped reminders and customer
payment status notifications. Ads, order updates and other customer push
notifications are not enabled by this release.

The daily reminder is computed from the saved due date and is scheduled at
09:00 America/Bogota, two days ahead. It does not send on the due date.
Receipts are private, and financially meaningful changes occur only when the
administrator verifies a proof. Filing and rejecting a proof do not alter the
credit account.

Synthetic Chromium tests: `AP_CHROME=/path/to/chromium python tests/credit-payments-browser.py`
and `AP_CHROME=/path/to/chromium python tests/admin-stats-browser.py`.
Do not use actual payments, account changes, or customer push messages as
smoke tests.
