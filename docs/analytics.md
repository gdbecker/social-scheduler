# Social Scheduler — Analytics

## Overview

Social Scheduler includes a read-only analytics component
that connects publication history with campaign metadata
and platform performance observations.

Analytics exports are intended for content performance
analysis, campaign reviews, and operational reporting.

## Architecture

The analytics component is independent of the publishing
engine and platform publishing adapters.

Modules are located under `scripts/analytics/`.

| Module | Responsibility |
| --- | --- |
| date_range.mjs | Timezone-aware publication date filters |
| collect_publications.mjs | Historical publication discovery |
| metrics.mjs | Metric normalization and content enrichment |
| csv.mjs | CSV serialization |
| export_insights.mjs | Export orchestration |
| platforms/ | Platform-specific analytics adapters |
| reporting.mjs | Progress reporting and metric completeness analysis |

## Current Implementation

Social Scheduler supports live, read-only analytics
collection across Threads, Bluesky, Mastodon, and Instagram.

Each analytics adapter retrieves available platform
metrics and publication metadata using remote
identifiers stored in the scheduler's publication history.

All platforms use the same normalized CSV schema.

| Capability | Threads | Bluesky | Mastodon | Instagram |
| --- | --- | --- | --- | --- |
| Views | Where available | Unavailable | Unavailable | Where available |
| Likes or favorites | Yes | Yes | Yes | Where available |
| Replies | Yes | Yes | Yes | Unavailable (separate comments field) |
| Reposts or boosts | Yes | Yes | Yes | Optional |
| Quotes | Yes | Yes | Server-dependent | Unavailable |
| Shares | Where available | Unavailable | Unavailable | Where available |
| Reach, comments, saves | Unavailable | Unavailable | Unavailable | Where available |
| Watch time | Unavailable | Unavailable | Unavailable | Optional Reel metrics |
| Published text | Yes | Yes | Source endpoint | Queue estimate when Unified Login caption unavailable |
| Publication URL | Yes | Yes | Yes | Where available |
| Media count | Yes | Yes | Yes | Carousel count from queue when API unavailable |

Unavailable metrics remain null in JSON and blank in CSV.

Successful collection does not require metrics that
the corresponding platform does not expose.

Offline exports and previews remain available.

## Usage

Export the last 21 calendar dates:

```bash
npm run analytics:export -- --days=21
```

Export the last seven calendar dates:

```bash
npm run analytics:export -- --days=7
```

Export a specific publication period:

```bash
npm run analytics:export -- \
  --from=2027-01-04 \
  --to=2027-01-24
```

Filter to one platform:

```bash
npm run analytics:export -- \
  --days=21 \
  --platform=threads
```

Filter to one account:

```bash
npm run analytics:export -- \
  --days=21 \
  --account=garretts_dev_desk
```

Preview without writing output files:

```bash
npm run analytics:export -- \
  --days=21 \
  --preview
```

## Date Range Behavior

Publication dates are evaluated using the scheduler's
configured timezone.

The default timezone is America/New_York.

Rolling date ranges include the current calendar date.

Explicit start and end dates are inclusive.

Date filters refer to actual publication dates, not
original planned publication dates.

Engagement observations represent cumulative platform
metrics at collection time.

They do not reconstruct engagement received exclusively
during an arbitrary historical date range.

## Observation Grain

Each row represents one known published platform
post or segment per analytics collection.

A universal content entry may produce multiple rows
across platforms and reply segments.

Confirmed segments from partial or uncertain publications
may be included when sufficient publication evidence exists.

Entries without valid remote identifiers or publication
timestamps are reported rather than fabricated. Missing-history
warnings can include older posted states outside the selected
range because there is no confirmed segment timestamp to filter.
A legacy posted status alone is not a collectable remote reference.

## Metric Definitions

Supported normalized metrics include:

- Views
- Likes or favorites
- Replies
- Reposts or boosts
- Quotes
- Shares

Unsupported or unavailable metrics remain null in JSON
and blank in CSV.

Confirmed zero counts remain numeric zero.

Core interactions for Threads, Bluesky and Mastodon are defined as:

Likes + Replies + Reposts

Instagram core interactions are likes + comments + shares + saves.
Each platform-specific total requires every component to be available.
Meta-reported total interactions are retained separately.

Engagement rate is defined as:

Core interactions / Views * 100

Engagement rate remains unavailable when view counts
are missing or zero.

Quotes and shares are retained as separate metrics. Instagram also
calculates a separate reach-based rate when reach is positive.

Cross-platform engagement rates should not be treated
as automatically comparable.

## Content Characteristics

Analytics rows include:

- Account and platform.
- Content ID and remote publication identifier.
- Theme and series.
- Source queue text.
- Individual published text, when available.
- Text provenance.
- Scheduled and actual publication timestamps.
- Publication delay.
- Post age.
- Local publication day and time.
- Character and word counts.
- Link, media, question, and hashtag indicators.

Content characteristics are descriptive heuristics,
not semantic classifications.

Automatically segmented text is not reconstructed as
confirmed published text without sufficient evidence.

## Export Files

Generated CSV files are stored under:

`analytics/exports/`

Structured JSON snapshots are stored under:

`analytics/snapshots/`

Each collection generates uniquely named files.

Previous observations are not intentionally overwritten.

JSON snapshots preserve collection metadata, warnings,
summary counts, and underlying values.

## CSV Handling

CSV text is escaped to support commas, quotation marks,
line breaks, and Unicode.

Formula-like text is protected when generating CSV files.

The JSON snapshot retains the original underlying values.

Remote publication identifiers should be imported as
text when using Excel, Power BI, or other applications
that infer column types.

## Collection Status

| Status | Meaning |
| --- | --- |
| not_collected | API metrics have not been requested |
| success | Requested observation collected successfully |
| partial | Only part of the observation is available |
| unavailable | Publication or metrics are inaccessible |
| error | Collection encountered a failure |

Missing metrics are never automatically represented
as zero engagement.

## Privacy

Generated analytics files are excluded from Git.

The analytics exporter does not intentionally modify
publication history or publish social media content.

Review exported data before sharing it externally.

## Repeated Collections

Multiple snapshots of the same publication represent
separate cumulative observations.

Do not sum repeated cumulative observations as if they
represent independent engagement events.

Use collection timestamps and post age when comparing
observations over time.

## Testing

Run analytics tests:

```bash
npm run test:analytics
```

Run the complete regression suite:

```bash
npm test
```

Automated analytics tests use synthetic publication
records and simulated observations.

## Threads Analytics

### Authentication

Threads analytics requires the following permissions:

- threads_basic
- threads_manage_insights

The recommended configuration uses dedicated local analytics
access tokens rather than production publishing tokens.

Required local environment variables:

- THREADS_GARRETTS_DEV_DESK_ANALYTICS_ACCESS_TOKEN
- THREADS_EDGE_STUDIO_ANALYTICS_ACCESS_TOKEN

The configured Threads user ID variables are reused for
account identity verification.

Analytics credentials must not be committed to Git or sent
to Cloudflare.

Production Threads token maintenance does not automatically
refresh the separate local analytics tokens.

### API Collection

The Threads analytics adapter uses read-only GET requests.

It verifies the authenticated account before retrieving
publication metadata and lifetime post insights.

Account verification is cached during each export.

The adapter retrieves publication references from the
existing scheduler publication history.

It does not retrieve arbitrary account posts that are
absent from the scheduler queue.

### Usage

Export seven calendar dates of GDD Threads performance:

```bash
npm run analytics:export -- \
  --days=7 \
  --platform=threads \
  --account=garretts_dev_desk
```

Preview eligible publications without API requests:

```bash
npm run analytics:export -- \
  --days=21 \
  --platform=threads \
  --preview
```

Export publication history without retrieving engagement:

```bash
npm run analytics:export -- \
  --days=21 \
  --offline
```

### Failure Handling

Authentication failures block further requests for the
affected account during the current collection.

Detected rate limits stop further Threads requests
during that collection.

Successful post metadata is retained when an Insights
request fails.

Invalid metric requests may trigger a single fallback
request for a smaller metric set.

Collection errors use predefined sanitized categories.

No raw authentication credentials or API error bodies
are intentionally exported.

### Metric Interpretation

Threads post insights represent cumulative lifetime
observations at collection time.

The selected date range filters publications by their
recorded publication dates, not by engagement dates.

Meta identifies certain metrics, including views and shares,
as still in development.

Missing metrics must not be interpreted as zero.

The normalized core interaction count is calculated as:

Likes + Replies + Reposts

Quotes and shares are retained separately.

### Testing

```bash
npm run test:analytics-threads
npm run test:analytics
npm test
```

Automated tests use mocked API responses and do not
require production credentials.

## Bluesky Analytics

### Authentication

Bluesky analytics uses the public Bluesky AppView API.

No access token or application password is required.

Requests are sent to:

https://public.api.bsky.app

The analytics adapter does not use production Bluesky
publishing credentials.

### Publication Identity

Publications are retrieved using their stored AT URIs.

Returned author DIDs and known historical CIDs are
validated before assigning engagement metrics.

Publication links use persistent DIDs rather than
potentially changing account handles.

### Metrics

The following fields are normalized:

- likeCount
- replyCount
- repostCount
- quoteCount

Views and shares are not exposed through the selected
endpoint and remain unavailable.

The returned post record supplies actual segment text.

Uploaded media is counted independently of external
link previews.

### Failure Handling

Deleted, restricted, or inaccessible publications
may not be returned by the public API.

Rate limits stop additional Bluesky requests during
the current export.

No engagement values are fabricated.

### Usage

```bash
npm run analytics:export -- \
  --days=21 \
  --platform=bluesky
```

## Mastodon Analytics

### Authentication

Mastodon analytics uses a dedicated local read-only
access token for each configured account.

Recommended scopes:

- read:accounts
- read:statuses

Local analytics credentials:

- MASTODON_GDD_ANALYTICS_ACCESS_TOKEN
- MASTODON_EDGE_ANALYTICS_ACCESS_TOKEN

Existing configured instance URLs are reused.

Analytics credentials do not fall back to publishing
access tokens.

### Publication Identity

The authenticated account is verified before collecting
publication data.

Returned status identifiers and account ownership are
validated against the requested publication.

Mastodon identifiers are local to their home instances.

### Metrics

The following status fields are normalized:

- favourites_count
- replies_count
- reblogs_count
- quotes_count

Quote counts depend on server support.

Views and shares are not available through the selected
endpoint.

### Published Text

Original plain-text content is requested through the
status source endpoint.

When source text is unavailable, engagement metrics
are retained and the observation may be marked partial.

Rendered HTML is not represented as confirmed original
source text.

The source queue text remains available separately.

### Rate Limits

Rate limits are tracked by instance during an export.

A rate-limited Mastodon instance does not automatically
block another instance, Threads, or Bluesky.

### Usage

```bash
npm run analytics:export -- \
  --days=21 \
  --platform=mastodon
```

### Limitations

Federated engagement counts reflect the information
available to the queried Mastodon instance.

Remote interactions may not be fully synchronized.

Server versions and configuration can affect endpoint
availability and quote metrics.

## Combined Collection

To collect available analytics for every supported
platform:

```bash
npm run analytics:export -- --days=21
```

To restrict the export to Garrett's Dev Desk:

```bash
npm run analytics:export -- \
  --days=21 \
  --account=garretts_dev_desk
```

Rows represent individual published segments rather
than unique content entries.

Group by content ID, account, and platform when
analyzing multi-segment content.

Do not interpret interaction counts as unique engaged
users.

View-based engagement rates should only be calculated
when valid view counts are available.

Repeated exports contain cumulative observations and
must not be summed without accounting for collection
time.

## Analytics Regression Tests

```bash
npm run test:analytics
npm run test:analytics-threads
npm run test:analytics-bluesky
npm run test:analytics-mastodon
npm run test:instagram-analytics
npm run test:analytics-all
npm test
```

The analytics test suites use mocked API responses
and synthetic publication records.

## Campaign Filters

Analytics exports support optional theme and series
filters in addition to date, platform, and account filters.

Filters use metadata stored in the original content queue.

Matching is case-insensitive and otherwise exact.

Multiple filters use AND matching.

### Export a Campaign

```bash
npm run analytics:export -- \
  --days=21 \
  --series=home_systems_record
```

### Export a Content Theme

```bash
npm run analytics:export -- \
  --days=30 \
  --theme=workplace_productivity
```

### Combined Campaign Filters

```bash
npm run analytics:export -- \
  --from=2027-01-04 \
  --to=2027-01-24 \
  --account=garretts_dev_desk \
  --series=home_systems_record
```

Campaign and theme filters are applied before requesting
platform analytics.

Filtered export filenames include the selected metadata.

The full filter values remain available in JSON snapshots.

An unmatched filter produces an empty dataset rather than
an API failure.

## Collection Progress

Live analytics exports display periodic progress messages.

Progress represents completed observation attempts,
including unsuccessful or partial observations.

It does not represent the percentage of successful
API requests.

Use quiet mode to suppress intermediate progress:

```bash
npm run analytics:export -- --days=21 --quiet
```

Final summaries and warnings remain visible.

Offline exports and previews do not display intermediate
API collection progress.

## Data Quality Reporting

The JSON snapshot includes a quality_report property
containing overall, platform-specific, and account-specific
summaries.

Reporting includes:

- Publication row counts.
- Unique content entry counts.
- Root and additional segment counts.
- Collection status counts.
- Rows with core interaction totals.
- Rows with known view counts.
- Rows with calculated engagement rates.
- Rows with confirmed publication text.
- Metric completeness.
- Expected platform metric coverage.

A confirmed zero is considered an available metric.

Unsupported platform metrics are excluded from the
expected platform coverage calculation.

Expected metrics for Threads:

- Views.
- Likes.
- Replies.
- Reposts.
- Quotes.
- Shares.

Expected metrics for Bluesky:

- Likes.
- Replies.
- Reposts.
- Quotes.

Expected metrics for Mastodon:

- Favorites.
- Replies.
- Boosts.

Mastodon quote counts are optional.

Expected metrics for Instagram are views, reach, likes, comments,
shares, and saves. Reposts, Meta-reported interactions and Reel
watch-time measurements are optional.

The shared export metric list is not an API request list. Each
adapter requests and evaluates its own supported metrics.

Threads expected coverage is a reporting benchmark,
not a guarantee that every metric will be returned.

A partial observation may still contain sufficient
information for a particular analytical purpose.

Offline exports intentionally have no collected
engagement metrics.

## Analytical Grain

A publication row represents one platform post or
published segment at a particular observation time.

A universal content entry can produce multiple rows.

Use content_id, account, platform, and segment_index
to distinguish content-level and publication-level
analysis.

Use platform_post_id and collected_at to distinguish
repeated observations of the same publication.

For Mastodon, platform identifiers must be interpreted
in their account and instance context.

Aggregated engagement counts represent interactions,
not unique engaged individuals.

## Comparing Historical Snapshots

Repeated exports contain cumulative observations.

Only calculate changes between matching publications
with valid metric values.

Do not sum repeated cumulative observations as if
they represent independent engagement events.

Consider the age of each publication and the time
between observations when interpreting results.

## Recommended Campaign Review Workflow

1. Synchronize the local Git repository.
2. Preview the desired campaign period.
3. Collect available platform analytics.
4. Review collection status and metric completeness.
5. Open the generated CSV.
6. Analyze the CSV using ChatGPT or another analytical tool.
7. Preserve the dated JSON snapshot for historical reference.
8. Apply useful findings to future content preparation.

Reusable ChatGPT analysis prompts are available in:

docs/analytics-prompts.md

## Current Limitations

Analytics discovery is based on the scheduler's stored
publication history.

Manually published posts absent from the content queue
are not automatically discovered.

Missing historical identifiers and timestamps may require
manual reconciliation.

Bluesky and Mastodon do not provide view counts through
the selected collection endpoints.

Mastodon results depend on the information available
to the queried instance.

Analytics exports do not measure sales, website
conversions, or reliable post-level link attribution.

The component does not automatically modify future
content based on engagement metrics.

## Final Regression Testing

Run every analytics test suite:

```bash
npm run test:analytics-all
```

Run the original three-platform and four-adapter integration tests:

```bash
npm run test:analytics-integration
```

Run the complete scheduler test suite:

```bash
npm test
```

Integration tests use synthetic publication histories
and mocked platform API responses.

## Instagram Analytics

Social Scheduler supports read-only Instagram media
Insights through its Unified Login analytics adapter.

Images, carousels and Reels recorded in publication
history are eligible for analytics collection.

All four platforms use a shared analytical schema defined
in scripts/analytics/metrics.mjs.

Instagram extends the schema with media format, reach,
comments, saves, platform-reported interaction totals,
optional Reel watch-time metrics, and reach-based
engagement rates.

Instagram core interactions are calculated as:

likes + comments + shares + saves

Existing Threads, Bluesky and Mastodon interaction
definitions remain unchanged.

Unavailable metrics remain null in JSON and blank in CSV.

A carousel represents one published parent media object.

See:

- [Instagram Analytics](instagram-analytics.md)
- [Social Intelligence Migration](instagram-analytics-migration.md)
