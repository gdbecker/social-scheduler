# Changelog

Notable development milestones for Social Scheduler.

## 1.2.1 — Publication History Reliability

- Verify remote publication history before syncing and after ambiguous Git push errors.
- Accept a commit already present on main, including an ancestor of a newer main.
- Retry synchronization with bounded backoff and HTTP/1.1 fallback.
- Stop on unrelated remote changes or unverified remote state; never force-push or rebase.
- Preserve the existing recovery artifact and workflow failure reporting.
- Add transport failure, remote divergence, shallow history, and local Git integration tests.
- No changes to publishing adapters, credentials, queue schema, or Cloudflare scheduling.
- Recovery after a genuinely unpersisted publication still requires a manual pause and reconciliation.

## 1.2.0 — Instagram and Production Monitoring

### Authentication

- Added Instagram Unified Login support.
- Added assigned Instagram account discovery.
- Added account identity and credential verification.
- Added dashboard-generated token validation.
- Added publishing and analytics capability checks.

### Multimedia Content Preparation

- Added Instagram image, carousel and Reel formats.
- Extended universal platform-specific content overrides.
- Added caption and hashtag validation.
- Added FFmpeg media preparation.
- Added FFprobe media inspection.
- Added offline Instagram content previews.
- Added commit-pinned media URL support.

### Instagram Publishing

- Added single-image publishing.
- Added ordered image carousel publishing.
- Added Reel publishing and feed-sharing options.
- Added bounded media container processing.
- Integrated Instagram into the universal publishing engine.
- Added independent publishing and automation controls.
- Preserved pending and published media identifiers, including the
  Instagram creation ID before the remote publication request.
- Corrected Instagram dry-run segment metadata.
- Expanded publishing regression tests.

### Production Monitoring

- Added independent production credential verification.
- Added configuration-driven credential target discovery.
- Added daily GitHub Actions health checks.
- Added credential expiration metadata and warnings.
- Added sanitized production health reports.
- Added intentional failure notification testing.
- Expanded credential recovery documentation.

### Analytics

- Added read-only Instagram media Insights collection.
- Added individual media Insights diagnostics with sanitized failure stages and HTTP/API codes.
- Excluded Facebook Login-only metadata from Unified Login requests; retained ownership checks and safe Reel classification.
- Added image, carousel and Reel classification.
- Added reach, comments, saves and platform interaction totals.
- Added optional Reel watch-time metric support.
- Added Instagram-specific engagement calculations.
- Added reach-based engagement rates.
- Expanded the shared analytical schema.
- Consolidated four-platform observations into unified reports.
- Preserved original three-platform interaction definitions.
- Expanded metric normalization and quality reporting.
- Added four-platform export regression tests using all four real
  adapters with mocked HTTP responses.
- Kept Threads API metric requests and completeness independent of
  the expanded cross-platform output schema.

### Architecture and Documentation

- Preserved existing Cloudflare scheduling infrastructure.
- Maintained separation between publishing and analytics.
- Preserved the universal publication history.
- Added Instagram publishing and analytics documentation.
- Added Social Intelligence migration documentation.
- Added no new npm dependencies for Instagram integration.

### Operational Limitations

- Initial Instagram media delivery uses public GitHub assets.
- Analytics availability varies by API and media type.
- Credential checks are periodic rather than continuous.
- Publication persistence depends on successful workflow
  execution and Git synchronization.
- Analytics collection is based on scheduler publication
  history rather than account-wide media discovery.

## 1.1.0 — External Scheduling and Campaign Analytics

### Cloudflare Scheduling

- Added a dedicated Cloudflare Worker for scheduled
  GitHub Actions dispatch.
- Added timezone-aware dispatch scheduling.
- Retained automatic Eastern daylight saving time handling.
- Added disabled, preview, and live Worker modes.
- Added separate GitHub API authentication.
- Added external dispatch freshness safeguards.
- Distinguished external scheduling from human
  workflow dispatch.
- Replaced native GitHub publishing cron triggers
  with Cloudflare dispatches.
- Retained the existing weekly Threads token renewal
  workflow.
- Added Cloudflare Worker regression tests.

### Analytics Foundation

- Added read-only publication history discovery.
- Added inclusive timezone-aware date ranges.
- Added account and platform filters.
- Added normalized publication and engagement schemas.
- Added publication delay and post age calculations.
- Added descriptive content characteristics.
- Added spreadsheet-aware CSV serialization.
- Added uniquely named local CSV and JSON exports.
- Added observation timestamps and collection statuses.

### Threads Analytics

- Added dedicated local Insights credentials.
- Added authenticated account verification.
- Added published text and permalink retrieval.
- Added available lifetime post engagement metrics.
- Added conservative rate-limit and authentication
  failure handling.
- Added mocked API regression tests.

### Bluesky Analytics

- Added unauthenticated public AppView collection.
- Added AT URI and CID validation.
- Added actual publication segment text retrieval.
- Added available likes, replies, reposts, and quotes.
- Added mocked API regression tests.

### Mastodon Analytics

- Added dedicated local read-only credentials.
- Added instance-aware status collection.
- Added authenticated publication ownership verification.
- Added original status source text retrieval.
- Added available favorites, replies, boosts, and quotes.
- Added instance-specific rate-limit isolation.
- Added mocked API regression tests.

### Unified Analytics

- Added campaign theme and series filters.
- Added collection progress reporting.
- Added quiet mode.
- Added platform-specific metric completeness reporting.
- Added overall and account-level quality summaries.
- Added three-platform integration tests.
- Added reusable campaign analysis prompts.
- Expanded architecture, account setup, and
  operational documentation.

### Additional Utilities

- Added a recursive legacy content bank converter.
- Added preview-first content conversion.
- Added backups and historical publication protection.

### Design Constraints

- Analytics remain independent of publishing.
- Generated analytics reports remain local.
- Unavailable metrics are not represented as zero.
- Repeated observations preserve their collection times.
- No dedicated database or additional paid
  infrastructure is required by the implementation.

## 1.0.0 — Initial Production Release

- Completed the consolidated production deployment.
- Added public repository documentation.
- Added architecture and content format references.
- Added account setup and operational guides.
- Added troubleshooting and migration documentation.
- Established a documented production maintenance process.

## 0.8.0 — Migration and Deployment

- Added legacy media migration utility.
- Added legacy content migration utility.
- Preserved existing publication histories.
- Introduced queue auditing.
- Consolidated existing publishing repositories.
- Added separate scheduled publishing control.
- Verified production publishing and credential maintenance.

## 0.7.0 — GitHub Actions Automation

- Added centralized publishing workflow.
- Added weekly Threads token renewal workflow.
- Added automated regression testing workflow.
- Introduced repository-level operational switches.
- Added publication history commits and recovery artifacts.
- Configured Node.js 24 execution.

## 0.6.0 — Mastodon Integration

- Added Mastodon publishing adapter.
- Added instance-specific limit discovery.
- Added text and image publication.
- Added connected replies.
- Added visibility and content warning options.
- Added deterministic idempotency keys.
- Added mocked Mastodon API tests.
- Verified live text and image publication.

## 0.5.0 — Threads Integration

- Added Threads publishing adapter.
- Added text, image, video, and carousel preparation.
- Added container readiness polling.
- Added local OAuth token generation.
- Added long-lived token renewal.
- Added GitHub Secret update integration.
- Added Threads publishing and authentication tests.

## 0.4.0 — Bluesky Integration

- Added Bluesky publishing adapter.
- Added authenticated session caching.
- Added Unicode-aware text segmentation.
- Added rich-text facet preparation.
- Added image uploads and alt text.
- Added connected reply chains.
- Added mocked Bluesky API tests.

## 0.3.0 — Central Publishing Engine

- Added chronological publication task processing.
- Added platform adapter registry.
- Added independent publication lifecycle management.
- Added conservative failure recovery.
- Added offline previews.
- Added simulated adapter integration tests.

## 0.2.0 — Shared Utilities

- Added configuration validation.
- Added account resolution.
- Added scheduling eligibility.
- Added text and media normalization.
- Added universal content validation.
- Added atomic JSON persistence.
- Added sanitized logging.
- Added shared utility tests.

## 0.1.0 — Repository Foundation

- Established repository organization.
- Defined the universal content format.
- Added centralized scheduler configuration.
- Added multi-account configuration.
- Established Node.js runtime requirements.
- Added environment variable templates.
- Added initial foundation tests.
