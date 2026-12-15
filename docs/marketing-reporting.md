# Marketing reporting operations

Apply only the generated [backoffice migration 0010](../drizzle/0010_marketing_daily.sql) through the reviewed backoffice migration process after the WebApp schema is ready. This migration adds marketing_daily. Existing independent print and campaign schema changes are outside this migration. The repository ignores older local Drizzle history. On a fresh checkout apply this single additive SQL file through the backoffice change process after verifying the migration ledger. Never run a partial Drizzle journal. Use the restricted Admin runtime and separate read-only provider credentials. Keep all secrets out of configuration files and command output.

## Daily collection

### Production job, 15 December 2026

The Admin web image contains the Next.js server. Build the reporting CLI separately with `gcloud builds submit --config=cloudbuild.marketing.yaml --substitutions=_IMAGE=IMAGE_URI` from a clean Admin source archive. Use an immutable commit tag and deploy its resolved digest to the `mythoria-marketing-daily` Cloud Run job in `europe-west9`. Preserve the existing job identity, secret version and private network settings during updates. Run one task at a time.

The daily schedule is 16:15 UTC. Cloud Scheduler sends an OAuth-authenticated POST to the Cloud Run v2 job execution endpoint. Its trigger identity only needs permission to invoke this job. The runtime reads the GA4 property and its regional BigQuery export. It uses a dedicated database login with read access to required reconciliation fields in Mythoria and only SELECT, INSERT and UPDATE on the backoffice daily table. Keep the password in Secret Manager. The dashboard needs only the two actual activation timestamps in the reporting configuration. Do not copy job credentials into the web service.

GA4 and export reads start on the UTC day containing the recorded GA4 activation. Local delivery checks still include earlier days. A current property day with no observed events remains pending. Missing historical data, thresholding and failed calls do not overwrite existing reports. Check execution status and per-source coverage, including recent exports marked pending. Scheduler delivery alone only confirms that an execution was requested. Pause the schedule if needed, inspect execution logs, then retry the affected date or the rolling refresh. Repeated runs upsert the same daily aggregates without sending conversions.

Run `npm run marketing:daily -- refresh` from Admin in an authenticated job with the normal database configuration. Schedule once daily after the property export in the authorised release. The command recomputes today and the four preceding days. Pass a single ISO day after refresh for a targeted recheck. The CLI writes daily aggregates to backoffice only. Configure MARKETING_REPORTING_CONFIG as a JSON object with the following optional fields.

| Field                                        | Meaning                                                                                   |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| searchSite                                   | Search Console property, using its exact registered URL or domain form                    |
| gaProperty, gaTimezone                       | GA4 numeric property ID as a string and property timezone                                 |
| googleCustomer, googleManager, googleVersion | Digit-only customer and optional manager IDs and supported API version such as v23        |
| chatTimezone                                 | ChatGPT Ads account timezone                                                              |
| exportDataset, stream, location              | BigQuery project.analytics_propertyId, numeric stream ID as a string and dataset location |
| ga4ActiveFrom, adsActiveFrom                 | Verified UTC activation timestamps, including Z. Omit when unknown                        |

Use Application Default Credentials with read access to each Google source, permission to run bounded BigQuery queries and read-only Google Ads account access. Bind MARKETING_GOOGLE_ADS_TOKEN and MARKETING_CHATGPT_ADS_KEY from Secret Manager to the job only. The latter is a reporting key, separate from conversion delivery. Unconfigured sources remain unavailable. API failures never overwrite a successfully observed day with a zero. Inspect freshness before interpreting provisional reports.

## Validated imports

Use `npm run marketing:daily -- import /path/to/daily.json` with a restricted JSON file containing an array of daily aggregates. Each source and date must be unique within the file. The same source, date and origin replace the existing aggregate atomically. API data takes precedence per metric. Never import customer references, search terms or click IDs.

```json
[
  {
    "source": "search",
    "day": "2026-12-01",
    "timezone": "America/Los_Angeles",
    "figures": { "clicks": 25 }
  },
  {
    "source": "googleAds",
    "day": "2026-12-01",
    "timezone": "Europe/Lisbon",
    "currency": "EUR",
    "figures": { "clicks": 8, "spend": 4.12, "conversions": 1 }
  }
]
```

chatgptAds uses the same fields as googleAds. ga4 accepts registrations, checkouts, purchases and refunds. Platform conversions use the provider's goals, reporting timezone and attribution window. They may overlap. Do not add them to revenue or derive channel acquisition costs from conversions alone.

## Reconciliation

A wrong session requires a confirmed difference between the exported and original client or session IDs. If either side lacks evidence and the available IDs agree, the result is an unknown session. Older payments can have an exported session without a saved checkout session. Never infer the original checkout from a later receipt.

Review missing eligible events, duplicate operations, overdue dispatch, failed attempts, missing sessions and high suppression (at least half of ten comparable events). Inspect aggregate BigQuery differences in cash allocation, original session and campaign. Export queries use explicit daily tables with a dry run and 50 MB cap. Missing exports remain pending for 48 hours after day close. Recheck at 24 hours, 48 hours and D+4. Investigate discrepancies without replaying suppressed events. Investigate any duplicate transaction or amount mismatch immediately. Keep customer-level records in their source systems. Restrict job output to counts and source status.
