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

## Current Implementation

The analytics foundation supports offline publication
history exports.

Platform engagement metrics are not collected until the
respective analytics adapters are implemented.

Offline exports do not contact social media APIs.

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
timestamps are reported rather than fabricated.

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

Core interactions are defined as:

Likes + Replies + Reposts

Core interaction totals are only calculated when all
three components are available.

Engagement rate is defined as:

Core interactions / Views * 100

Engagement rate remains unavailable when view counts
are missing or zero.

Quotes and shares are retained as separate metrics.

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
