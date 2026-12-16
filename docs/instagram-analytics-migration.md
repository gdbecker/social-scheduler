# Instagram Analytics — Social Intelligence Handoff

Social Scheduler remains the operational source of truth for queue metadata, published media IDs, timestamps and publication history. Social Intelligence is the intended long-term home for collection, historical observations and campaign evaluation. No migration is performed by this release.

## Reuse

- `scripts/analytics/platforms/instagram.mjs`: core `collectMedia({ accountId, mediaId, expectedFormat })` and common `collect(publication, context)` interface.
- `scripts/shared/instagram-api.mjs`: existing credential resolver, account verification and read-only Graph helper. Migrate only the read-only functionality, not publishing operations.
- `scripts/analytics/metrics.mjs`: canonical `CSV_COLUMNS`, `METRIC_FIELDS`, `deriveInstagramMetrics`, and shared row construction.
- `scripts/analytics/collect_publications.mjs`: account, `remoteReference`, content ID and publication timestamps.
- `scripts/analytics/reporting.mjs`: expected metric coverage and quality reporting.
- `tests/instagram-analytics.test.mjs`: adapter and unified report regression tests.

## Compatibility

Schema version remains 1 because the eight new columns are additive; existing strict-schema consumers still need their column allowlists updated. Keep the previous three-platform metric definitions unchanged. Instagram uses likes + comments + shares + saves, with a separate reported platform total. Keep view-based and reach-based rates distinct, nulls distinct from zero, and remote IDs as strings. A carousel is one parent publication. Preserve collection timestamps and do not sum cumulative snapshots.

## Unified Login metadata compatibility

Do not request Facebook Login-only `caption` or `media_product_type` as required Unified Login fields. The adapter preserves the queue caption as an estimate when API text is unavailable, verifies ownership, and uses remote media type with a corroborating Reel permalink, Reel-only field or explicit queue format. Preserve the bounded invalid-parameter metadata fallback and sanitized failure-stage diagnostics during migration.

The Threads adapter owns a separate six-metric API request/completeness list. Do not use the cross-platform `METRIC_FIELDS` union as the API query list when migrating other adapters.

## Migration gates

Verify all three Instagram media formats, account identity, analytics-only credential use, optional watch-time units, four-platform consolidation, offline isolation, partial results, rate-limit isolation and no publication-history writes. Preserve old reports rather than rewriting them. Account-wide discovery, scheduled snapshots and metric batching can be separate Social Intelligence enhancements.
