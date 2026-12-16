# Instagram Analytics

Social Scheduler collects read-only media Insights for images, carousels and Reels recorded in its publication history. The Unified Login analytics credential is local; publishing credentials are not a fallback. Keep your verified API version and account configuration.

## Commands

```bash
npm run credentials:check -- --platform=instagram --purpose=analytics
npm run instagram:inspect -- --media-id=MEDIA_ID
# For a known Reel if the API does not identify its product surface:
npm run instagram:inspect -- --media-id=REEL_MEDIA_ID --format=reel
npm run analytics:export -- --days=21 --platform=instagram --preview
npm run analytics:export -- --days=21 --platform=instagram
npm run analytics:export -- --days=21 --account=garretts_dev_desk --platform=all
```

Use a published media ID from `platforms.instagram.published_posts[0].id`, not a creation container ID. Preview writes no files; offline writes reports without API requests. Live collection does not publish or modify queue history.

## Shared export contract

`metrics.mjs` owns the CSV column list, metric normalization, row construction and engagement calculations. All four platforms share that contract. The original columns retain their order; these fields are appended:

- media_format
- reach
- comments
- saves
- platform_total_interactions
- avg_watch_time_ms
- total_watch_time_ms
- engagement_rate_reach_pct

Missing values are null in JSON and empty in CSV; confirmed zeros are numeric. Import remote identifiers as text when using spreadsheet software. Instagram image/carousel format is confirmed by `media_type`. A Reel can be identified by its Reel permalink, the API Reel-only `is_shared_to_feed` field, or a matching explicit scheduler format for a verified VIDEO media object. Caption provenance and media count provenance are retained. Carousel children are not independent observations. Queue history determines the publication date filter and timestamps in the report.

Instagram total interactions = likes + comments + shares + saves, only when all four are known. Meta's total is separate. The original three platforms retain likes + replies + reposts as their core interaction definition. Rates are core interactions divided by views or (Instagram only) reach, multiplied by 100; zero or missing denominators produce null. These rates are not the percentage of unique viewers who engaged, and totals are not directly comparable across platforms.

Watch-time metrics are optional and requested only for Reels. Verify units and availability for the configured API version before using them in analysis. If unverified, omit those metrics from collection by changing `INSTAGRAM_REEL_METRICS` to an empty frozen array and update the associated tests accordingly. The fields remain in the schema.

## Unified Login metadata compatibility

The [Meta IG Media reference](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media) marks `caption` and `media_product_type` as Facebook Login-only fields. They are therefore excluded from the required Unified Login metadata request. The collector still verifies media ID and owner ID and/or username before requesting Insights. If a metadata query is rejected with an invalid parameter error, it tries a bounded sequence of smaller supported field profiles. It does not retry authentication, permission, transport or rate-limit failures.

A queue-derived caption remains `text_source: queue_estimate` unless the API or publication history actually provides text. The standalone diagnostic may show the caption as unavailable; that alone does not indicate an Insights failure. An explicit Reel format hint must agree with the remote media type and must be used only for known Reels, not arbitrary videos.

The individual diagnostic reports the failing stage, HTTP status and API code when available, without exposing raw API messages or credentials. JSON snapshot warnings retain sanitized stage diagnostics. `invalid_or_unsupported_request` can also indicate a wrong or inaccessible media ID; if minimal metadata fails, confirm that the published ID belongs to the assigned account using the read-only account media edge. Do not substitute container creation IDs or bypass account ownership checks.

[Meta Media Insights reference](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights): Unified Login uses `graph.facebook.com` with `instagram_basic` and `instagram_manage_insights`. Data can be delayed; empty results remain null, not zero.

## Collection quality

The collector verifies the account and media ownership, isolates unsupported metrics, preserves partial observations, and stops further Instagram requests for an account after authentication or permission failures, or for the adapter after rate limiting. A supported public media counter may supply likes or comments when the corresponding Insights metric is unavailable. Optional unsupported metrics do not alone make a successful core observation partial. Review `collection_status`, `collection_error`, the quality report and snapshot warnings. An unavailable metric is never assumed to be zero.

Each observation is cumulative at collection time, not activity during the publication date range. Do not sum repeated snapshots. Compare posts of similar age and media format. The export is scheduler-history-based, not account-wide discovery.

## Privacy and testing

Keep `.env`, `analytics/exports/` and `analytics/snapshots/` out of the public repository. Run `npm run test:instagram-analytics`, `npm run test:analytics-all` and `npm test`. The tests use synthetic credentials and mock responses. Actual Meta permissions and metric availability require live diagnostics.
