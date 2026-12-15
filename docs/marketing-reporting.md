# Marketing reporting operations

Apply only the generated [backoffice migration 0010](../drizzle/0010_marketing_daily.sql) through the reviewed backoffice migration process after the WebApp schema is ready. This migration adds marketing_daily. Existing independent print and campaign schema changes are outside this migration. The repository ignores older local Drizzle history. On a fresh checkout apply this single additive SQL file through the backoffice change process after verifying the migration ledger. Never run a partial Drizzle journal. Use the restricted Admin runtime and separate read-only provider credentials. Keep all secrets out of configuration files and command output.

## Daily collection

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

Review missing eligible events, duplicate operations, overdue dispatch, failed attempts, missing sessions and high suppression (at least half of ten comparable events). Inspect aggregate BigQuery differences in cash allocation, original session and campaign. Export queries use explicit daily tables with a dry run and 50 MB cap. Missing exports remain pending for 48 hours after day close. Recheck at 24 hours, 48 hours and D+4. Investigate discrepancies without replaying suppressed events. Investigate any duplicate transaction or amount mismatch immediately. Keep customer-level records in their source systems. Restrict job output to counts and source status.
