# Queue and publishing

## Audit and offline preview
```bash
npm run queue:audit
npm run post:dry-run
TARGET_PLATFORM=threads npm run post:dry-run
TARGET_PLATFORM=bluesky npm run post:dry-run
TARGET_PLATFORM=mastodon npm run post:dry-run
TARGET_PLATFORM=instagram npm run post:dry-run
TARGET_ACCOUNT=edge_studio npm run post:dry-run
TARGET_PLATFORM=instagram TARGET_ACCOUNT=garretts_dev_desk TARGET_POST_ID=YOUR_POST_ID npm run post:dry-run
```
Audit takes no documented flags. Publishing selectors are environment variables, not `--platform` or `--post-id` flags. Preview validates queued content without authenticating or modifying history; it can inspect future content. Instagram previews require FFprobe and existing media files.

| Environment override | Values / meaning |
|---|---|
| DRY_RUN | true / false; post:dry-run forces true; post:due CLI defaults true if unset |
| TARGET_PLATFORM | all, threads, bluesky, mastodon, instagram |
| TARGET_ACCOUNT | all, garretts_dev_desk, edge_studio |
| TARGET_POST_ID | exact content ID; empty = no restriction |
| MAX_LATENESS_MINUTES | positive number; overrides scheduler config |
| ALLOW_LATE_POSTS | true only effective in manual context |
| GITHUB_EVENT_NAME | workflow_dispatch for manual context |
| EXECUTION_SOURCE | manual for manual context; cloudflare for external scheduling |
| GITHUB_REPOSITORY | owner/repository for media delivery |
| MEDIA_COMMIT_SHA | full commit SHA; required for Instagram media |
| INSTAGRAM_PUBLISHING_ENABLED | true required for live Instagram |

## Recommended live method: GitHub Actions
First preview a specific post:
```bash
gh workflow run social-scheduler.yml --ref main \
  -f platform=instagram -f account=garretts_dev_desk \
  -f post_id=YOUR_POST_ID -f dry_run=true \
  -f allow_late_posts=false -f execution_source=manual
```
Then, only when ready for public publication and content is due:
```bash
gh workflow run social-scheduler.yml --ref main \
  -f platform=instagram -f account=garretts_dev_desk \
  -f post_id=YOUR_POST_ID -f dry_run=false \
  -f allow_late_posts=false -f execution_source=manual
```
For a deliberately overdue queued post, change only `allow_late_posts=true` after checking remote profile/history. This does not make future posts due, revive missed/error states, or bypass account/platform controls. Manual execution bypasses publishing windows, not future-date checks. For text platforms replace `platform` with desired name; `all` selects all included destinations. Avoid broad live runs unless intentional.

## Workflow inputs (complete)
| Input | Accepted values | Source default |
|---|---|---|
| platform | all, threads, bluesky, mastodon, instagram | all |
| account | all, garretts_dev_desk, edge_studio | all |
| post_id | exact ID or empty | empty |
| dry_run | true/false | true |
| allow_late_posts | true/false | **true** in supplied YAML; explicitly use false normally |
| execution_source | manual/cloudflare | manual |
| dispatch_time | external UTC ISO timestamp | empty; leave empty for manual |

## Local live publishing (advanced, normally avoid)
`npm run post:due` uses `.env`; if `DRY_RUN=false` there it can publish. Prefer GitHub Actions because it serializes runs and persists remote queue history. A local run does not automatically push history and can race the cloud scheduler. If ever needed, pause scheduled runs, verify no active jobs, synchronize queue, set an exact target and manual context, confirm credentials and committed media, then run:
```bash
DRY_RUN=false GITHUB_EVENT_NAME=workflow_dispatch EXECUTION_SOURCE=manual \
  TARGET_PLATFORM=threads TARGET_ACCOUNT=garretts_dev_desk \
  TARGET_POST_ID=YOUR_POST_ID ALLOW_LATE_POSTS=false npm run post:due
```
For Instagram also require `INSTAGRAM_PUBLISHING_ENABLED=true`, correct public `GITHUB_REPOSITORY` and `MEDIA_COMMIT_SHA`. Inspect and commit resulting history before resuming. Never use a broad local live run casually.

## Scheduling and content
Eastern windows (end exclusive): 09:17–10:00, 12:07–13:00, 15:02–16:00, 18:07–19:00. Common content times 09:15, 12:00, 15:00, 18:00. Use explicit offsets (-05:00 winter, -04:00 summer) on actual dates. Only listed platforms publish. Instagram overrides its own caption, media, format and schedule. New content uses queued state, unique IDs, no invented history. Keep reference examples outside `posts/`. See repo `docs/content-format.md` for schema.
