# Social Scheduler — Troubleshooting

## Overview

This guide provides diagnostic starting points for common
development and production issues.

Always distinguish between:

- Local validation failures.
- Authentication failures.
- Publication preparation failures.
- Ambiguous remote publication outcomes.
- Publication history persistence failures.

A failed scheduler execution does not necessarily mean that
no content was published.

## 1. Node.js Runtime Problems

### Symptoms

- `structuredClone is not defined`
- `t.after is not a function`
- Missing Fetch API functionality
- Unsupported environment-file command options
- Numerous unrelated automated test failures

### Diagnosis

```bash
node --version
npm --version
which node
which npm
```

Social Scheduler targets Node.js 24 or later.

If using NVM:

```bash
nvm use
```

If Node.js 24 is not installed:

```bash
nvm install 24
nvm use 24
```

Reinstall locked dependencies:

```bash
npm ci
npm test
```

Do not rewrite working application code to accommodate an
unsupported runtime.

## 2. Automated Test Failures

Run the relevant test suite independently.

```bash
npm run test:foundation
npm run test:shared
npm run test:engine
npm run test:bluesky
npm run test:threads
npm run test:threads-auth
npm run test:mastodon
```

To run a single named test:

```bash
node --test \
  --test-name-pattern="Name of test" \
  tests/mastodon.test.mjs
```

For lengthy test output:

```bash
npm test > /tmp/social-scheduler-tests.log 2>&1
```

Inspect the final results:

```bash
tail -n 35 /tmp/social-scheduler-tests.log
```

Investigate the first meaningful error before attempting to
fix every subsequent failure.

Multiple failures can originate from one shared dependency,
incorrect fixture, runtime problem, or variable-scope error.

## 3. Queue and Configuration Problems

| Symptom | Possible Cause |
| --- | --- |
| Duplicate post ID | ID reused across queue files |
| No publication tasks | Empty queue or restrictive filters |
| Unknown account | Invalid account identifier |
| Unknown platform | Unsupported destination |
| Invalid timestamp | Missing offset or malformed ISO date |
| Invalid JSON | Missing comma, quote, or bracket |
| Platform disabled | Global or account-level setting |
| Queued entry contains history | Unsafe publication reset |

Run:

```bash
npm run queue:audit
npm run post:dry-run
```

Do not resolve duplicate IDs by blindly renaming historical
publication records.

Determine whether the duplicate entries represent the same
content before modifying them.

## 4. Scheduling Problems

### Post Remains Queued

Possible causes:

- Scheduled time has not arrived.
- Publishing window is closed.
- Platform or account is disabled.
- GitHub publishing variables are disabled.
- Target filters exclude the entry.
- Workflow execution was delayed or omitted.

### Post Becomes Missed

The publication exceeded the configured maximum lateness.

Decide whether the content remains useful before rescheduling it.

### Workflow Runs Late

GitHub Actions scheduling is best-effort.

A delayed run outside the permitted window may exit without
processing the queue.

Do not widen publishing windows merely to conceal an unrelated
workflow failure.

## 5. Threads Problems

### Missing or Invalid User ID

Verify that the configured numeric Threads user ID is present
and belongs to the account associated with the access token.

A valid access token alone is insufficient when the adapter
also requires an explicit user ID.

### Authentication or Permission Failure

Common diagnostic starting points:

| API Code | Possible Cause |
| --- | --- |
| 190 | Invalid or expired credential |
| 100 | Invalid request parameter or endpoint |
| 10 | Permission or authorization issue |
| 200 | Permission or authorization issue |

These codes are not definitive diagnoses.

Review the request phase and official API documentation.

### Platform Preparation Failed

Inspect the underlying sanitized error.

Potential causes include:

- Missing credentials.
- Invalid user ID.
- Unsupported media.
- Rejected container creation request.
- Failed container processing.
- Closed publishing window.

The failure may occur before any visible publication is attempted.

Verify the remote account before resetting the entry.

### Media Container Problems

| Status | Interpretation |
| --- | --- |
| IN_PROGRESS | Container is still processing |
| FINISHED | Container is ready |
| ERROR | Processing failed |
| EXPIRED | Container expired |
| PUBLISHED | Container may already have been published |

If a publication becomes uncertain, inspect the saved container
identifier when available.

### Repository Media Unavailable

Confirm:

- The image exists in the repository.
- The file is committed and pushed.
- The repository or media host is publicly accessible.
- The raw media URL resolves without authentication.
- The referenced commit contains the media file.
- The actual media format is supported.

Local files alone are insufficient for Threads repository-hosted
media publishing.

## 6. Bluesky Problems

### Authentication Failure

Confirm:

- Account identifier is correct.
- Application password is valid.
- The app password belongs to the intended account.
- The credential has not been revoked.

Do not use the primary account password in place of a dedicated
application password.

### Text Validation Failure

Check both grapheme count and UTF-8 byte limits.

Automatic segmentation protects URLs and Unicode graphemes,
but certain oversized or unusual text structures can still
require manual adjustment.

### Image Upload Failure

Check:

- File existence.
- Supported image format.
- Configured image size limit.
- Actual image validity.

A filename extension alone does not establish that an image
has valid contents.

### Invalid Publication Reference

A successful Bluesky publication should return an AT URI and CID.

If the response is missing required identifiers, inspect the
actual account before attempting another publication.

## 7. Mastodon Problems

### Authentication Failure

Verify:

- Instance URL uses HTTPS.
- Instance URL matches the account's home server.
- Access token belongs to the intended account.
- Application permissions allow publishing and media uploads.

### HTTP Errors

| Status | Possible Cause |
| --- | --- |
| 401 | Invalid or revoked credential |
| 403 | Permission or instance restrictions |
| 404 | Incorrect endpoint or instance |
| 413 | Media or request too large |
| 422 | Validation failure |
| 429 | Rate limit reached |
| 503 | Temporary server unavailability |

### Instance Limit Differences

Mastodon servers may define different limits for:

- Text length.
- URL character allowance.
- Number of attachments.
- Image size.
- Supported MIME types.
- Attachment descriptions.

Offline previews use fallback values.

Live publication can discover actual instance settings.

### Asynchronous Media Processing

A media status response may indicate that processing is incomplete,
including an HTTP 206 response without a JSON body.

The adapter performs bounded readiness polling.

If processing fails or times out, verify media compatibility and
server availability.

### Idempotency Test Failures

Idempotency keys should be stable for repeated attempts to publish
the same content segment.

Distinct authenticated accounts should be represented by distinct
mocked account identities in tests.

Different access tokens can belong to the same remote account.

Mastodon's idempotency mechanism is time-limited and does not
guarantee permanent duplicate protection.

## 8. GitHub Actions Problems

### Workflow Does Not Appear

Check:

- Workflow file location.
- YAML validity.
- Default branch.
- Repository Actions permissions.
- Workflow enablement status.

### Workflow Job Is Skipped

Review the repository variables and selected branch.

Manual dry runs remain available when live publishing is disabled.

### Dependency Installation Failure

Verify that `package.json` and `package-lock.json` are synchronized.

Use:

```bash
npm ci
```

### Git Push Failure

Potential causes:

- Concurrent content edits.
- Branch protection.
- Repository rulesets.
- Insufficient workflow permissions.
- Network failure.

Pause publishing and inspect the recovery artifact if available.

Do not force-push publication history.

## 9. Threads Token Renewal Problems

Possible causes:

- Expired token.
- Token not yet eligible for renewal.
- Incorrect user ID.
- Wrong account identity.
- Expired GitHub PAT.
- Missing repository Secrets permissions.
- Disabled renewal variable.

A successful secret-listing preflight does not establish that
the PAT has working secret-write permissions.

Verify that the refreshed access token secret was actually updated.

If renewal succeeds remotely but the GitHub Secret update fails,
manual credential recovery may be necessary.

## 10. Recovering Publication States

| State | Safe Next Action |
| --- | --- |
| error | Identify failure phase and verify remote outcome |
| missed | Decide whether to reschedule |
| partial | Identify already published segments |
| uncertain | Verify actual remote platform |
| publishing | Investigate interrupted execution |
| posted | Preserve history |

Do not automatically reset partial or uncertain states.

When recreating only missing segments, use appropriate new
content identifiers and account for reply relationships.

## 11. Historical Issues Resolved During Development

### Incorrect Node.js Version

Multiple engine and Mastodon tests failed because the local
terminal was using an older Node.js runtime.

Switching to Node.js 24 restored the required runtime features.

### Threads User ID Missing

A live Threads preparation failure was traced to a missing
numeric account identifier.

Correct account configuration resolved the issue.

### Logger Variable Scope

A debugging statement was placed inside a utility function
that did not receive a logger.

Moving it into the adapter preparation function restored
the affected tests.

### Mastodon Mock Account Identity

An idempotency test used different access tokens but returned
the same remote account identity for both.

Correcting the mocked identities made the test accurately
represent two distinct accounts.

These issues demonstrate the importance of isolating the
environment, configuration, application logic, and test fixtures
during troubleshooting.

## 12. Diagnostic Information to Collect

When investigating a failure, record:

- Node.js version.
- Scheduler version or Git commit.
- Workflow run identifier.
- Platform and account identifier.
- Content ID.
- Publication status.
- Failure phase.
- Sanitized error message.
- Relevant HTTP status or API code.
- Whether the content appeared remotely.
- Whether publication history was persisted.

Never include credentials in troubleshooting reports.
