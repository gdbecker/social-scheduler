# Social Scheduler — Operations Guide

## 1. Overview

This guide describes the routine operation of Social Scheduler,
including content preparation, publishing, maintenance, and recovery.

## 2. Normal Content Preparation

Start from the latest repository state.

```bash
cd ~/GitHub/social-scheduler

nvm use

git pull --ff-only
```

Create or update the appropriate content JSON file under `posts/`.

Add required media under `media/`.

Validate the intended content:

```bash
npm run post:dry-run
npm run queue:audit
```

Review changes:

```bash
git status
git diff
```

Commit the intended content and media files:

```bash
git add posts media
git diff --cached --stat

git commit -m "Queue upcoming social content"
git push origin main
```

Avoid editing or pushing queue files while a live publishing
workflow is actively processing them.

Never overwrite newer publication history with an older local copy.

## 3. Publishing Schedule

Default timezone:

America/New_York

| Suggested Content Time | Publishing Window |
| --- | --- |
| 9:15 AM | 9:17–10:00 AM |
| 12:00 PM | 12:07–1:00 PM |
| 3:00 PM | 3:02–4:00 PM |
| 6:00 PM | 6:07–7:00 PM |

The workflow requests multiple executions within each window.

GitHub Actions may delay or omit scheduled executions.

The maximum lateness is controlled by `config/scheduler.json`
(`scheduler.max_lateness_minutes`) and may be overridden by
`MAX_LATENESS_MINUTES`. Review the intended production limit before
deployment. A conservative limit is 60 minutes; larger values can
allow posts to be published in a later window or on the following day.

A post may remain queued until a permitted execution evaluates it.

## 4. Operational Controls

| Repository Variable | Purpose |
| --- | --- |
| SOCIAL_PUBLISHING_ENABLED | Permit live publishing |
| SOCIAL_SCHEDULE_ENABLED | Permit scheduled publishing |
| THREADS_TOKEN_REFRESH_ENABLED | Permit Threads token renewal |
| INSTAGRAM_PUBLISHING_ENABLED | Permit Instagram publishing |
| INSTAGRAM_AUTOMATION_ENABLED | Permit scheduled Instagram publishing |
| SOCIAL_CREDENTIAL_HEALTH_ENABLED | Permit daily credential monitoring |

### Normal Production

```text
SOCIAL_PUBLISHING_ENABLED=true
SOCIAL_SCHEDULE_ENABLED=true
THREADS_TOKEN_REFRESH_ENABLED=true
```

### Pause Scheduled Publishing Only

```text
SOCIAL_PUBLISHING_ENABLED=true
SOCIAL_SCHEDULE_ENABLED=false
```

Manual live publishing remains available.

### Pause All Live GitHub Publishing

```text
SOCIAL_PUBLISHING_ENABLED=false
SOCIAL_SCHEDULE_ENABLED=false
```

Manual dry runs remain available.

### Pause Threads Renewal

```text
THREADS_TOKEN_REFRESH_ENABLED=false
```

Avoid leaving renewal disabled indefinitely.

Repository variables do not necessarily stop an already running or
previously queued workflow.

Inspect active runs separately.

These GitHub controls do not govern independently executed local
publishing commands.

## 5. Manual GitHub Actions Execution

Navigate to:

Actions > Social Scheduler > Run workflow

Available filters:

- Platform.
- Account.
- Specific content ID.
- Dry-run mode.
- Allow late posts.

Use `main` as the workflow branch.

For controlled testing, select one platform, one account, and
one specific content ID.

Manual live runs bypass the normal publishing windows but still
require due content and applicable enablement settings.

The late-post override is separate and should remain disabled
unless intentionally recovering overdue content.

## 6. Local Commands

### Full Dry Run

```bash
npm run post:dry-run
```

### Platform-Specific Preview

```bash
TARGET_PLATFORM=mastodon npm run post:dry-run
```

### Account-Specific Preview

```bash
TARGET_ACCOUNT=garretts_dev_desk npm run post:dry-run
```

### Targeted Preview

```bash
TARGET_PLATFORM=bluesky \
TARGET_ACCOUNT=garretts_dev_desk \
TARGET_POST_ID=example-post-001 \
npm run post:dry-run
```

Dry-run mode does not publish, upload media, or modify queue files.

### Controlled Local Live Publication

Only use this when explicitly intending to publish real content.

```bash
DRY_RUN=false \
TARGET_PLATFORM=bluesky \
TARGET_ACCOUNT=garretts_dev_desk \
TARGET_POST_ID=example-post-001 \
GITHUB_EVENT_NAME=workflow_dispatch \
ALLOW_LATE_POSTS=false \
npm run post:due
```

Replace the example ID with a real, eligible content entry.

The platform and account must be enabled and credentials must be valid.

Do not run local live publishing simultaneously with GitHub-hosted
publishing.

If a local live publication succeeds, its updated queue history must
be committed and pushed before the automated scheduler resumes.

## 7. Queue Auditing

Run:

```bash
npm run queue:audit
```

The audit summarizes publication states by account and platform.

Review:

- Error states.
- Partial publications.
- Uncertain publications.
- Interrupted publishing states.
- Overdue queued content.
- Invalid content entries.

A successful audit does not establish that every publication succeeded.

Missed publications can be reviewed separately when deciding whether
to reschedule content.

## 8. Publication State Management

### Posted

Do not reset a confirmed publication to queued.

### Error

Inspect the error phase and verify whether any remote publication
occurred before requeuing.

### Missed

Decide whether the content is still relevant.

If intentionally rescheduling, assign an appropriate future timestamp
and restore the queued state after checking its history.

### Partial

Some publication segments have already succeeded.

Do not automatically repeat the complete entry.

Identify missing segments and create an intentional recovery plan.

### Uncertain

Verify the actual remote platform before attempting another publication.

An uncertain request may have succeeded remotely.

### Publishing

A stale publishing state indicates an interrupted or incomplete
execution and requires review.

## 9. Threads Token Maintenance

The renewal workflow requests execution every Sunday at
6:17 AM Eastern Time.

Review its execution history weekly.

Successful renewal should update the appropriate GitHub Secrets.

If renewal fails:

1. Check token validity.
2. Check configured account identity.
3. Check the GitHub PAT expiration date.
4. Verify repository Secrets permissions.
5. Review sanitized workflow logs.
6. Regenerate credentials when necessary.

Local `.env` credentials are not synchronized automatically when
GitHub Secrets are refreshed.

## 10. Automated Testing

Run the full test suite before changing publishing behavior:

```bash
npm ci
npm run check:syntax
npm test
```

The regression testing workflow also runs on relevant source,
configuration, dependency, and workflow changes.

Automated tests do not require live publication credentials.

## 11. Routine Maintenance

| Frequency | Task |
| --- | --- |
| Before content changes | Pull latest repository state |
| Before pushing content | Run dry run and audit |
| Daily during initial deployment | Review publishing outcomes |
| Weekly | Review queue and token renewal |
| Monthly | Review unresolved and missed publications |
| Before PAT expiration | Replace the renewal PAT |
| After API or dependency changes | Run regression and controlled live tests |

## 12. Emergency Publishing Pause

If duplicate posts, incorrect routing, or missing publication history
are discovered:

1. Set SOCIAL_PUBLISHING_ENABLED to false.
2. Set SOCIAL_SCHEDULE_ENABLED to false.
3. Disable the publishing workflow if additional isolation is needed.
4. Inspect running and pending executions.
5. Stop independent local publishing processes.
6. Reconcile publication history with the actual social accounts.

Cancellation can itself leave an ambiguous publication outcome.

Re-enable publishing only after queue integrity has been restored.

## 13. Failed Publication History Persistence

The workflow creates one publication-history commit and synchronizes it using
`scripts/utilities/sync_publication_history.mjs`. It checks remote main directly,
accepts an already-present commit (including an ancestor of a later main),
and makes at most three push attempts with 2- and 4-second retry delays.
Retries after the first attempt use HTTP/1.1. The remote checks use HTTP/1.1
and each Git invocation has a 45-second timeout. If main has unrelated changes
or its state cannot be verified, no blind push, force-push, rebase, or automatic
queue overwrite is attempted.

A transport error followed by remote confirmation is a successful persistence
step. The publishing result itself is never changed. If persistence still fails,
the existing seven-day recovery artifact and failure summary remain in effect.
Retries never invoke platform publishing APIs.

To check an ambiguous historical run locally (replace the example SHA):

```bash
git fetch origin main
git log origin/main --oneline -15
git merge-base --is-ancestor d508bcd origin/main
```

An exit status of zero from the last command shows the commit is in main's
history. Verify the affected queue entries too. Do not rerun the publishing
workflow as a way to retry a Git push.

If a publication succeeds but its history cannot be confirmed on GitHub:

1. Pause live publishing immediately.
2. Inspect the failed workflow.
3. Download the recovery artifact if available.
4. Identify confirmed remote publications.
5. Pull the latest repository version.
6. Merge the recovered history into the correct queue entries.
7. Preserve unrelated content changes.
8. Run a dry run and queue audit.
9. Commit the reconciled history.
10. Resume publishing after verification.

Never assume a failed workflow means nothing was published.

Never force-push an older recovery queue over newer repository data.

Recovery artifacts are best-effort and may be unavailable after
a runner crash or cancellation. The synchronization retry is not a durable
cross-platform transaction or an automatic publishing lock: if the commit
really was not saved, unattended subsequent runs could still see stale queue
entries. Pause publishing promptly and reconcile before resuming. Do not
blindly replace whole monthly files from an artifact.

## 14. Backups

The Git repository provides version history for committed content
and publication records.

Periodic Git bundles can provide additional backups.

```bash
git bundle create /path/to/backup/social-scheduler.bundle --all
```

Ignored environment files, untracked media, and GitHub Secrets are
not included in Git bundles.

Maintain credential recovery procedures separately.

## 15. Responsible Operation

Social Scheduler is intended to support legitimate, reviewed
publishing activity.

Maintain a reasonable posting cadence.

Respect platform-specific automation requirements and community rules.

Do not use the scheduler to distribute spam or repeatedly retry
ambiguous publications.

## Cloudflare-Based Scheduling

Scheduled publishing is initiated by a Cloudflare Worker rather
than GitHub's native publishing cron.

The Worker checks its dispatch schedule every minute using the
America/New_York timezone.

GitHub Actions still executes all publication tasks.

Manual workflow dispatch remains available.

### Execution Sources

- manual: Human-triggered workflow.
- cloudflare: Externally scheduled workflow.

Cloudflare-triggered workflows enforce normal publishing windows
and do not permit overdue publication overrides.

### Worker Modes

The SCHEDULER_MODE configuration supports disabled, preview,
and live operation.

### Pause Automatic Publishing

Set SOCIAL_SCHEDULE_ENABLED=false in GitHub.

To stop Cloudflare from requesting workflows entirely, change
SCHEDULER_MODE to disabled in the Wrangler configuration and
redeploy the Worker.

Existing active workflows require separate review.

### Troubleshooting

If Cloudflare accepts a cron invocation but GitHub does not
create a workflow, inspect the Worker logs, GitHub PAT permissions,
token expiration, and workflow configuration.

If GitHub creates a workflow but publishing fails, investigate
the GitHub Actions execution logs.

If publication history cannot be persisted, pause live publishing
and reconcile the actual platform results before retrying.

### Maintenance

Keep publishing windows synchronized between:

- config/scheduler.json
- cloudflare/scheduler-trigger/worker.js

Review Cloudflare dispatch activity periodically.

Renew the GitHub dispatch PAT before expiration.

The separate Threads token renewal workflow continues using
GitHub's native weekly schedule.

## Campaign Analytics Collection

Before generating analytics, synchronize the local
repository with the latest publication history.

```bash
git pull --ff-only
```

Preview the intended export:

```bash
npm run analytics:export -- \
  --days=21 \
  --account=garretts_dev_desk \
  --preview
```

Collect live analytics:

```bash
npm run analytics:export -- \
  --days=21 \
  --account=garretts_dev_desk
```

For campaign-specific analysis, include a series filter:

```bash
npm run analytics:export -- \
  --days=21 \
  --series=home_systems_record
```

Review:

- Number of exported publication rows.
- Collection status counts.
- Missing publication references.
- Invalid or missing timestamps.
- Platform metric completeness.
- Available core interaction totals.
- Available actual publication text.

The exporter can retain useful observations even when
some API requests fail.

Generated files are stored under:

analytics/exports/

analytics/snapshots/

Keep generated performance reports private.

The analytics component must not be used to reset,
requeue, or modify existing publication history.

Review dedicated local analytics credentials when
authentication or permission failures occur.

Production publishing and token renewal remain independent.

See docs/analytics.md for detailed command usage and
metric interpretation.

See docs/analytics-prompts.md for reusable campaign
review prompts.

## Local Credential Health Checks

Use the credential health command to verify local
platform authentication before performing live
publishing or analytics operations.

    npm run credentials:check

Check a specific platform:

    npm run credentials:check -- --platform=threads

Check a particular credential purpose:

    npm run credentials:check -- --purpose=publishing

Run these checks after changing social media passwords,
regenerating application credentials, or experiencing
authentication failures.

Successful identity verification does not guarantee
all publishing or analytics permissions are available.

Local credential checks do not directly verify the
encrypted credentials stored in GitHub Secrets.

See docs/instagram-setup.md for Instagram authorization
and capability verification procedures.

## Instagram Publishing Operations

Instagram uses independent publishing and automation
repository variables.

To stop automatic Instagram publishing while retaining
targeted manual capability, set:

INSTAGRAM_AUTOMATION_ENABLED=false

To stop all new Instagram publishing attempts, set:

INSTAGRAM_PUBLISHING_ENABLED=false

Existing Threads, Bluesky, and Mastodon publishing can
continue while Instagram is disabled.

Already-running workflows may require separate review.

Failed or uncertain Instagram publication attempts must
be reconciled before manual recovery.

See docs/instagram-publishing.md for troubleshooting.

## Production Credential Health Monitoring

Production credential verification is performed by:

.github/workflows/credential-health.yml

The workflow runs daily at 12:37 UTC when enabled.

Enable monitoring:

    gh variable set SOCIAL_CREDENTIAL_HEALTH_ENABLED --body true

Disable scheduled monitoring:

    gh variable set SOCIAL_CREDENTIAL_HEALTH_ENABLED --body false

Run a manual production check:

    gh workflow run credential-health.yml --ref main

The health workflow verifies enabled account-platform
publishing credentials and recorded expiration metadata.

It does not publish content or modify the queue.

Review GitHub Actions job summaries when warnings or
failures occur.

See docs/credential-maintenance.md for platform-specific
credential recovery procedures and notification testing.