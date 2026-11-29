# Hyperion Maritime Supabase Free transition runbook

Updated 29 November 2026, Philippines. The production project is `hyperion-maritime` (`evnjoezffghtrzqacwcj`). The organization remains on Pro.

## Production baseline

| Resource | Live sample on 29 November | Documented Free limit |
| --- | ---: | ---: |
| PostgreSQL database | 67,114,675 bytes (64.0 MiB) | 500 MB |
| Storage | 21,568,962 bytes (20.6 MiB), 235 objects | 1 GB |
| Uncached egress | Billing-period usage pending | 5 GB/month |
| Cached egress | Billing-period usage pending | 5 GB/month |
| Edge Function invocations | Billing-period usage pending | 500,000/month |
| Auth monthly active users | Billing-period usage pending | 50,000 MAU |
| Log ingestion | 0.386 GB in the 6 November usage export | 1 GB/month |
| Log queries | 94.416 GB in the 6 November usage export | 100 GB/month at the included ingest allowance |

The database measured 738,244,275 bytes before the one-time cleanup. The live verification found 366 current progress rows, zero historical revisions and zero session archives. Every current row used the version-1 bookmark-only format, and the database trigger and row-level security were enabled. The approved cleanup is complete. Keep all 235 existing Storage objects unless a separate dependency audit establishes that they can be removed.

Supabase retains accounts, payments, license records, eligible bookmarks with their deletion markers, and compact mastered-question marks (including unmarks). Both apps keep mistakes, history, answers, sessions and study time on-device; free practice mastery stays local too. Older clients without the supported `bookmarks-only-v1` or `bookmarks-mastery-v1` policies receive HTTP 426 for cloud progress requests. Bookmark-only clients can keep synchronizing without erasing mastery. Updated clients receive HTTP 410 for retired archive and recovery actions. The signed offline license and current paid question access still require current entitlement checks.

[Supabase pricing](https://supabase.com/pricing) · [Egress quotas](https://supabase.com/docs/guides/platform/manage-your-usage/egress)

## Recovery before changing plans

1. Create an encrypted production database export and retain it outside Supabase and the public GitHub repositories. The existing workflow in this public repository cannot produce a private production backup. Use a trusted machine or a separately controlled private backup environment, with a documented recovery interval and an independently held decryption key.
2. Export the actual private Storage objects from both `question-banks` and `question-bank-media`. Verify paths and checksums. The database export contains Storage metadata only.
3. Perform an isolated restore. Verify Auth and profile rows, checkout and payment records, website and Google Play grants, lifetime access, bookmark values and deletion markers, and restored file hashes. Keep the date, backup and restore evidence, and the identity of the operator who can recover the encryption key. CI's synthetic restore exercises the tooling with test data.
4. Record the OAuth and SMTP setup, Edge Function and webhook configuration, external keys, and scheduled jobs required to resume service on an isolated recovery project. Keep the secrets in a protected recovery location.

[Independent database backup procedure](independent-database-backups.md) · [Supabase backups](https://supabase.com/docs/guides/platform/backups)

## Usage and compute checks

- Export the organization's actual uncached and cached egress, billable Edge invocations, Auth MAU and Storage usage from **Billing → Usage** across a representative billing period. Include the added egress for regular offsite backups. Check a post-rollout period so requests from old client and function versions can be identified.
- Review Log Ingestion and Log Query separately. The 6 November export was an early sample of the 3 November to 3 December billing cycle and already showed 94.416 GB of Log Query against today's 100 GB Free allowance. Obtain a fresh export and use the [diagnostic log runbook](diagnostic-log-searches.md) to keep future queries narrow.
- In **Observability**, inspect at least seven representative post-rollout days, including peaks and Google Play reconciliation. Record the lowest Disk I/O Budget balance, CPU and I/O wait, RAM and swap, read/write IOPS, throughput, and errors or timeouts. Compare with the current Nano limits and retain margin for bursts.
- Run the read-only reports [Free quota headroom](../supabase/reports/free-tier-readiness.sql), [Nano I/O readiness](../supabase/reports/nano-io-readiness.sql), and [daily database trends](../supabase/reports/nano-daily-usage-trends.sql). The daily job samples aggregate counters at 08:10 Manila time and retains 45 days. Two samples with the same counter reset times can show a rate. Billing records and infrastructure metrics remain the sources for billed egress and Disk I/O Budget.

[Supabase usage](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Log Query limits](https://supabase.com/docs/guides/platform/manage-your-usage/logs-query) · [Compute and disk](https://supabase.com/docs/guides/platform/compute-and-disk)

## Application acceptance and change window

1. Exercise Google sign-in, website manual QR Ph or bank-transfer claim submission and approval, Google Play linking and revocation, and paid and expired license behavior. Use controlled test records and avoid duplicate live payments. Verify older Android clients keep local study records and verify the updated Play build can sync eligible bookmarks.
2. Test bookmark additions and removals through offline reconnect and account switching. Verify that practice history and saved sessions resume on the original device and that an unlicensed account cannot download full question banks. Test signed offline review using a downloaded pack.
3. Confirm quota and Nano headroom, verify the offsite restore and accept Free's inactivity-pause and backup limitations before scheduling the plan change. Use a low-traffic window, monitor sign-in, payments, entitlement refresh and bookmarks afterward, and identify who can restore paid compute if needed.

[Free project pausing](https://supabase.com/docs/guides/platform/free-project-pausing) · [Managing the subscription](https://supabase.com/docs/guides/platform/manage-your-subscription) · [Saved data and recovery](SAVED_DATA_RECOVERY.md)
