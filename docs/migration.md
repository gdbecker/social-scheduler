# Social Scheduler — Legacy Migration

## Overview

Social Scheduler evolved from two independent repositories:

- `threads-scheduler`
- `bluesky-scheduler`

The migration consolidated their content queues, media libraries,
publication histories, account configurations, and automation.

Mastodon was introduced as a new publishing destination in the
consolidated architecture.

## Migration Objectives

- Eliminate duplicated scheduling infrastructure.
- Preserve existing publication history.
- Maintain account-specific content organization.
- Reuse media files.
- Preserve platform-specific differences.
- Prevent previously published content from being republished.
- Establish a controlled production cutover.

## 1. Source and Destination Layout

```text
GitHub/
├── threads-scheduler/
├── bluesky-scheduler/
└── social-scheduler/
```

Alternative source directories can be supplied using:

```text
THREADS_REPO_DIR
BLUESKY_REPO_DIR
```

Migration utilities assume trusted local source directories.

## 2. Migration Utilities

### Media Migration

`scripts/migration/merge_media.mjs`

Responsibilities:

- Discover legacy media files.
- Preserve repository-relative paths.
- Compare files using SHA-256 hashes.
- Skip identical files at matching paths.
- Report conflicting media.
- Refuse to overwrite existing files.

Preview:

```bash
npm run migrate:media
```

Apply:

```bash
APPLY_MIGRATION=true npm run migrate:media
```

### Content Migration

`scripts/migration/migrate_posts.mjs`

Responsibilities:

- Discover legacy JSON queues.
- Normalize account identifiers.
- Convert legacy publication states.
- Preserve known publication identifiers.
- Merge matching content IDs.
- Retain platform-specific differences.
- Validate resulting universal entries.
- Group migrated content by account and month.

Preview:

```bash
npm run migrate:posts
```

Apply:

```bash
APPLY_MIGRATION=true npm run migrate:posts
```

Apply mode is intended for a controlled one-time migration.

The utilities are not designed as continuous synchronization tools.

## 3. Legacy Content Format

```json
{
  "id": "example-post-001",
  "account": "garretts_dev_desk",
  "scheduled_at": "2026-06-15T09:15:00-04:00",
  "posts": [
    "Example content."
  ],
  "media": [],
  "alt": [],
  "status": "posted"
}
```

Each legacy repository stored one platform's publication state at
the content-entry level.

## 4. Universal Content Format

```json
{
  "id": "example-post-001",
  "account": "garretts_dev_desk",
  "scheduled_at": "2026-06-15T09:15:00-04:00",
  "posts": [
    "Example content."
  ],
  "media": [],
  "alt": [],
  "platforms": {
    "threads": {
      "status": "posted"
    },
    "bluesky": {
      "status": "posted"
    }
  }
}
```

The universal format supports separate publication states within
one content entry.

Only platforms present in the legacy sources are migrated.

Mastodon is not automatically added to historical content.

## 5. Merge Rules

Entries are merged using exact content IDs and compatible
canonical account identifiers.

The migration does not infer semantic equivalence between
differently named entries.

| Source Condition | Migration Behavior |
| --- | --- |
| Matching IDs and account | Merge destinations |
| Different text | Preserve platform override |
| Different schedule | Preserve platform override |
| Different media | Preserve platform override |
| Different accounts for same ID | Report conflict |
| Duplicate ID within platform | Report conflict |
| Already posted | Retain posted state |
| Interrupted publishing | Convert to uncertain |
| Queued with publication evidence | Convert to uncertain |
| Overdue queued entry | Convert to missed |
| Unrecognized status | Block migration |

Theme and series metadata conflicts retain the first source
value and produce warnings.

## 6. Publication History

Known Threads and Bluesky publication records are converted into
the consolidated platform history format.

Historical records may be incomplete.

An existing posted state is preserved even when some remote
identifiers are missing.

The original repositories remain an archive for legacy metadata
that was not mapped into the new schema.

Raw historical API error messages are intentionally not copied.

## 7. Migration Procedure

### Preparation

1. Pull the latest versions of all repositories.
2. Create backup bundles.
3. Configure destination credentials.
4. Preview media migration.
5. Resolve media conflicts.
6. Preview content migration.
7. Resolve schema and identifier conflicts.

### Cutover

1. Disable destination live publishing and token renewal.
2. Disable legacy publishing workflows.
3. Disable legacy token renewal.
4. Allow active runs to finish or reconcile interrupted runs.
5. Pull final legacy publication histories.
6. Create final source backups.
7. Rerun media migration.
8. Apply content migration.

### Validation

1. Inspect migrated historical publication states.
2. Verify upcoming content and platform overrides.
3. Verify media paths.
4. Run the queue audit.
5. Run offline previews.
6. Run automated regression tests.
7. Commit and push the migrated repository.

### Production Activation

1. Enable the intended platform and account configurations.
2. Permit manual live publishing only.
3. Perform targeted GitHub Actions integration tests.
4. Verify remote content and saved publication history.
5. Verify Threads token renewal.
6. Enable scheduled publishing.
7. Monitor the initial production period.

## 8. Migration Safety

Migration utilities default to preview mode.

Existing destination migration files are not overwritten intentionally.

However, the overall migration is not transactional across every
file.

A filesystem failure may leave a partially completed migration.

Inspect generated output before repeating an interrupted migration.

Preserve legacy backups until the consolidated scheduler has
operated successfully.

## 9. Rollback

Do not simply reactivate a legacy scheduler after the consolidated
system has published content.

The legacy repository may not contain the latest publication history.

A safe rollback requires:

1. Pause and drain consolidated publishing.
2. Identify publications created after cutover.
3. Reconcile their history into the legacy repositories.
4. Verify credentials.
5. Verify queued content.
6. Reactivate only the intended legacy workflow.

## 10. Project Outcome

The migration transformed separate platform-specific automation
systems into one configurable publishing engine with independent
platform adapters and publication histories.

The consolidated system reduces repeated content preparation,
duplicated media management, and platform-specific maintenance.

Legacy repositories can be retained with workflows disabled or
archived after successful production verification.
