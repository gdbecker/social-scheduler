# Social Scheduler — Architecture

## 1. Overview

Social Scheduler is a modular publishing engine that coordinates
scheduled content distribution across Threads, Bluesky, Mastodon, and Instagram.

The system was developed to consolidate previously independent
publishing workflows into a shared, maintainable architecture.

Its primary design goal is to separate common operational
responsibilities from platform-specific API requirements.

## 2. Design Principles

### Separation of Concerns

Scheduling, account resolution, content validation, media handling,
publication tracking, and persistence are shared responsibilities.

Authentication and API-specific publication behavior belong to
individual platform adapters.

### Configuration Over Hardcoding

Publishing accounts, environment variable mappings, platform limits,
publishing windows, and scheduling policies are managed through
centralized JSON configuration.

### Explicit Publication Intent

A content entry must explicitly identify its intended publishing
destinations.

Adding a platform adapter does not automatically publish existing
content to that platform.

### Conservative Failure Recovery

When a publication may have succeeded remotely but cannot be confirmed,
the system records an uncertain state rather than automatically
repeating the request.

### Minimal Infrastructure

The project uses Cloudflare Workers, GitHub Actions, repository-based JSON files, native
Node.js functionality, and a small dependency footprint.

No dedicated database or continuously running server is required.

## 3. System Context

```mermaid
flowchart LR
    U[Content Author] --> Q[GitHub Repository]
    Q --> W[GitHub Actions]
    X[Cloudflare Scheduler] --> W
    W --> E[Scheduler Engine]

    S[GitHub Secrets] --> E
    C[Configuration] --> E

    E --> T[Threads]
    E --> B[Bluesky]
    E --> M[Mastodon]
    E --> I[Instagram]

    E --> H[Publication History]
    H --> Q
```

The repository serves as both the source of scheduled content and
the storage location for publication history.

GitHub Actions provides periodic execution rather than hosting a
persistent application process.

## 4. Application Layers

### Configuration Layer

Files:

- `config/scheduler.json`
- `config/accounts.json`

Responsibilities:

- Define publishing windows and timezone.
- Configure platform availability.
- Map account identifiers to credentials.
- Define content and media limits.
- Establish publication recovery policies.

### Shared Utility Layer

Located under `scripts/shared/`.

| Module | Responsibility |
| --- | --- |
| config.mjs | Configuration loading and validation |
| accounts.mjs | Account routing and credentials |
| scheduling.mjs | Publication eligibility and time calculations |
| text.mjs | Text counting and segmentation |
| media.mjs | Media normalization and validation |
| validation.mjs | Universal content schema validation |
| storage.mjs | Queue discovery and atomic JSON writes |
| logger.mjs | Sanitized logging |
| http.mjs | Shared JSON HTTP requests |
| queue.mjs | Publication task construction and ordering |
| publication.mjs | Publication lifecycle and state transitions |

These modules prevent the individual platform adapters from
duplicating common logic.

### Publishing Engine

Entry point:

`scripts/post_due.mjs`

The publishing engine coordinates execution.

It:

1. Loads configuration and runtime options.
2. Checks the permitted publishing window.
3. Discovers content queue files.
4. Validates queue integrity.
5. Builds platform-specific publication tasks.
6. Applies target filters.
7. Processes tasks sequentially.
8. Records outcomes.
9. Produces an execution summary.

### Platform Adapter Layer

Located under `scripts/platforms/`.

The adapter registry maps platform identifiers to implementations.

Each adapter implements two core operations:

```javascript
async prepare(context) {
  // Validate platform-specific content.
  // Authenticate if required.
  // Prepare text and upload or process media.
  // Return prepared publication segments.
}

async publishSegment(context) {
  // Publish a prepared segment.
  // Return the remote publication reference.
}
```

Preparation must not intentionally create a visible publication.

The central engine remains responsible for publication state and
queue persistence.

## 5. Platform Implementations

### Threads

Threads uses a container-based publishing process.

```mermaid
flowchart TD
    A[Resolve Text and Media] --> B[Create Container]
    B --> C[Check Container Readiness]
    C --> D[Persist Pending Publication]
    D --> E[Publish Container]
    E --> F[Return Post ID]
```

Carousels require child media containers and a parent container.

Repository-hosted media is resolved to publicly accessible URLs.
GitHub-hosted publishing uses the checked-out commit SHA to identify
the intended version of a media file.

Multiple text segments are published as independent Threads posts.

### Bluesky

Bluesky uses AT Protocol records.

The adapter:

- Authenticates using an app password.
- Reuses authenticated sessions within an execution.
- Applies Unicode-aware text segmentation.
- Prepares rich-text facets.
- Uploads image blobs.
- Creates root and reply records.
- Returns AT URIs and CIDs.

### Mastodon

Mastodon uses an instance-specific REST API.

The adapter:

- Resolves the configured instance.
- Verifies the authenticated account.
- Discovers server-specific limits.
- Prepares text using estimated Mastodon character rules.
- Uploads images using multipart requests.
- Checks asynchronous media processing.
- Publishes statuses and connected replies.
- Supports visibility and content warnings.
- Generates deterministic idempotency keys.

Server behavior may vary between Mastodon installations.

### Instagram

Instagram uses Unified Login and a media-container publishing flow.
FFprobe validates JPEG and H.264 MP4 media; commit-pinned GitHub URLs
provide assets for Meta ingestion. Image carousels use child containers
and one published parent. Reels and carousels each produce a single
published media reference. The engine retains the pending creation ID
before publishing and requires reconciliation after ambiguous writes.

Publishing and automatic scheduling are controlled independently.

## 6. Content Data Model

A universal content entry contains:

- A unique content identifier.
- A canonical publishing account.
- Shared content and metadata.
- A timezone-aware publication timestamp.
- Shared media references.
- Explicit platform publication objects.

Platform objects contain independent publication states and may
override shared content, scheduling, and media.

This design allows a single entry to represent several related but
independently managed publications.

## 7. Publication Lifecycle

```mermaid
stateDiagram-v2
    [*] --> queued

    queued --> missed: Too late
    queued --> error: Preparation fails
    queued --> publishing: Prepared and eligible

    publishing --> posted: All segments confirmed
    publishing --> partial: Some segments completed
    publishing --> uncertain: Outcome cannot be confirmed

    queued --> uncertain: Conflicting historical evidence

    error --> queued: Manual verified recovery
    missed --> queued: Manual rescheduling
    partial --> queued: Manual reconciliation only
    uncertain --> queued: Manual reconciliation only
```

The diagram illustrates intended lifecycle behavior rather than
a formally enforced state-machine implementation.

The engine does not automatically retry partial or uncertain
publications.

Manual recovery must account for publication segments that have
already succeeded.

## 8. Scheduling Model

Content timestamps are stored as ISO 8601 values with explicit
timezone offsets.

Scheduled execution requires:

- An explicitly selected platform.
- An enabled account.
- An enabled global and account-level platform.
- A queued publication state.
- A due scheduled timestamp.
- An acceptable lateness value.
- An open publishing window.

The default timezone is America/New_York.

Manual execution can bypass normal publishing windows.
An explicit manual option can permit overdue content.

Future content remains ineligible.

## 9. Persistence Model

The repository is the system's primary queue and historical store.

During publication, the engine records pending attempts and
confirmed publication references using local atomic JSON writes.

After execution, GitHub Actions commits updated queue files
back to the repository.

Advantages:

- Human-readable data.
- Git-based change history.
- Straightforward backups.
- No database hosting.
- Simple local inspection and debugging.

Trade-offs:

- Git push conflicts are possible.
- Publication results are not remotely durable until pushed.
- Runner failures can interrupt persistence.
- Large historical queues increase scanning overhead.
- Exactly-once delivery is not guaranteed.

The workflow attempts to preserve recovery artifacts when the
publication-history push fails.

## 10. Authentication Architecture

Credentials are supplied through environment variables.

Local development uses an ignored `.env` file.

GitHub-hosted execution uses repository secrets.

Threads credentials require periodic renewal.

Bluesky uses account-specific app passwords.

Mastodon uses instance-specific access tokens.

Credentials remain separate from the content queue and account
configuration files.

## 11. Automation Architecture

Three GitHub Actions workflows coordinate production operations.

### Publishing

Processes eligible content and commits publication history.

### Credential Renewal

Refreshes configured Threads access tokens independently of
ordinary publishing.

### Continuous Integration

Runs syntax checks and automated regression tests when relevant
application files change.

Publishing and credential renewal share a concurrency group.

This limits overlapping executions but does not establish a
durable task queue or guaranteed execution order.

## 12. Testing Strategy

The project uses Node.js's built-in test runner.

Testing is organized into several layers:

1. Configuration and foundation tests.
2. Shared utility tests.
3. Central engine tests using simulated adapters.
4. Platform-specific tests using mocked API responses.
5. Threads authentication and renewal tests.
6. Controlled live integration testing.
7. GitHub Actions regression testing.

Tests cover deterministic application behavior without requiring
live social media credentials.

Mocked API tests do not eliminate the need to verify compatibility
with external platforms.

## 13. Architectural Trade-offs

Social Scheduler prioritizes simplicity and maintainability over
enterprise-scale infrastructure.

It deliberately avoids introducing:

- A persistent database.
- A distributed task broker.
- A custom authentication server.
- A separate frontend.
- Multiple continuously running services.

These components may become appropriate if publication volume,
operational requirements, or collaboration needs increase.

## 14. Potential Future Improvements

- Durable publication-intent storage outside the runner.
- Automatic publication reconciliation.
- Improved Git conflict recovery.
- A local-first content preparation interface.
- Queue archival and retention policies.
- Additional publishing platforms.
- More complete media validation.
- Optional scheduling triggers independent of GitHub cron.
- Structured operational metrics and alerts.

Future improvements should address demonstrated operational needs
rather than introduce unnecessary infrastructure.

## Analytics Architecture

Social Scheduler includes an independent read-only
analytics subsystem.

The analytics subsystem reuses the existing scheduler
configuration, account mappings, HTTP client, publication
history, and shared validation utilities.

It does not execute publishing operations.

### Analytics Data Flow

1. Load existing publication queue documents.
2. Validate universal content identifiers.
3. Discover confirmed remote publication references.
4. Apply publication date and metadata filters.
5. Route observations to platform analytics adapters.
6. Retrieve available publication metadata and metrics.
7. Normalize metrics into the shared analytics schema.
8. Calculate descriptive content characteristics.
9. Generate collection quality summaries.
10. Write local CSV exports and JSON snapshots.

### Analytics Adapters

Each analytics adapter exposes a common collection
interface:

collect(publication, context)

The adapter returns normalized metrics, optional actual
publication text, publication URL, media count, collection
status, and sanitized error categories.

Analytics adapters are separate from publishing adapters.

### Platform Authentication

Threads uses dedicated local Insights credentials.

Bluesky uses unauthenticated public AppView requests.

Mastodon uses dedicated local read-only application
credentials and configured instance origins.

Instagram uses separate local Unified Login analytics credentials.
Each adapter owns its supported API metrics; the shared row schema
contains the union of all supported output measurements.

### Persistence

Generated CSV and JSON analytics files are stored locally
under the ignored analytics directory.

Publication queue documents remain unchanged.

Each export receives a unique filename.

The JSON snapshot retains observation metadata,
collection settings, warnings, and completeness summaries.

The CSV retains the detailed normalized analytical rows.

### Failure Isolation

Individual observations are collected sequentially.

Platform-specific errors are retained without automatically
terminating unrelated platform collections.

Detected rate limits may stop further requests to the
affected platform or Mastodon instance.

Unavailable metrics are represented as missing values
rather than fabricated zeroes.

### Infrastructure

Analytics collection is initiated locally.

No additional GitHub Actions workflow, Cloudflare Worker,
database, or paid hosting service is required.

The existing Cloudflare scheduling infrastructure remains
responsible only for initiating publishing workflows. The independent
daily GitHub Actions credential health workflow checks configured
production publishing credentials and operator-maintained expiration
metadata, without publishing or collecting analytics.
