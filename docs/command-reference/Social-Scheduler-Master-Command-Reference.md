# Social Scheduler — Master command reference

**Version baseline:** v1.2.0 • December 15, 2026 • macOS / Node.js 24 • Garrett’s Dev Desk

Personal reference for the four-platform scheduler. Open this folder in Obsidian or any Markdown editor. The individual notes are also combined into a single master Markdown file outside the ZIP.

## Index

- [01 — Quick reference](01%20-%20Quick%20Reference.md)
- [02 — Terminal and setup](02%20-%20Terminal%20and%20Setup.md)
- [03 — Queue and publishing](03%20-%20Queue%20and%20Publishing.md)
- [04 — Analytics](04%20-%20Analytics.md)
- [05 — Instagram media](05%20-%20Instagram%20Media.md)
- [06 — Credentials](06%20-%20Credentials.md)
- [07 — GitHub Actions and controls](07%20-%20GitHub%20Actions%20and%20Controls.md)
- [08 — Cloudflare](08%20-%20Cloudflare.md)
- [09 — Tests and troubleshooting](09%20-%20Tests%20and%20Troubleshooting.md)
- [10 — Git everyday](10%20-%20Git%20Everyday.md)
- [11 — Tags and releases](11%20-%20Tags%20and%20Releases.md)
- [12 — Migration and backups](12%20-%20Migration%20and%20Backups.md)
- [13 — Recovery runbooks](13%20-%20Recovery%20Runbooks.md)
- [14 — Complete npm inventory](14%20-%20Complete%20npm%20Inventory.md)
- [15 — Environment and configuration](15%20-%20Environment%20and%20Configuration.md)

## Safety and conventions

Commands are intended for the repository root unless stated otherwise. Replace sample IDs, dates, paths and account names before running. Run commands individually when checking results. `--` separates npm arguments from script arguments; scheduler publishing uses environment variables, not analytics-style flags. GitHub `-f` fields are workflow inputs, not npm flags.

- **Read-only:** inspections, previews, status and tests (tests may create temporary fixtures).
- **Local write:** media preparation, offline exports, editing, staging, commits, migration apply.
- **Remote action:** live publish, token renewal, push, workflow dispatch, secrets, variables, deployments. Read the surrounding instructions first.

Never put actual tokens in this notebook, shell command history, screenshots, or Git. Public GitHub media and workflow logs are public. A successful workflow dispatch does not guarantee publication. Never blindly retry uncertain writes.

## Basis and limitations

Built from the supplied `social-scheduler.zip` source archive, overlaid with `social-scheduler-v1.2.0-release-corrections.zip` (the final replacement package), plus the established release workflow. Exact script inventory comes from the resulting package.json. CLI arguments and defaults were checked against script parsers; workflow inputs and schedules against YAML. General Git/macOS commands are supplemental reference material. The live tagged checkout was not retrieved; your later local edits may differ. No commands were executed against your production accounts. The archive is a reference, not a replacement for source code.

Notable differences from earlier conversation: the supplied workflow defaults `allow_late_posts` to **true**; always specify false for ordinary runs. The supplied scheduler config has 1500 minutes of lateness, while the final .env.example uses 60; check your actual policy. Threads renewal YAML specifies an Eastern timezone; health monitoring uses fixed UTC. Instagram Unified Login uses existing-token mode, not legacy OAuth. Analytics remain in this repo as a working fallback while Social Intelligence evolves.

---

# Quick reference — everyday commands

## Start a session
```bash
cd ~/GitHub/social-scheduler
nvm use
node --version
git status -sb
git pull --ff-only
```
Pull only with a clean or safely managed working tree.

## Queue new content
```bash
npm run queue:audit
npm run post:dry-run
git status --short
git add -- posts/garretts-dev-desk/01_2027.json media/instagram/home-systems/
git diff --cached --stat
git diff --cached --name-only
git commit -m "Queue January campaign content"
git push origin main
```
Example paths must exist; stage only intended files. Eligible content can publish automatically once pushed.

## Weekly analytics
```bash
git pull --ff-only
npm run analytics:export -- --days=7 --account=garretts_dev_desk --platform=all --preview
npm run analytics:export -- --days=7 --account=garretts_dev_desk --platform=all
open analytics/exports
open analytics/snapshots
```
## Instagram only
```bash
npm run analytics:export -- --days=21 --platform=instagram --account=garretts_dev_desk
npm run credentials:check -- --platform=instagram
npm run instagram:prepare -- image ~/Downloads/slide.png media/instagram/slide.jpg portrait
```
## Before a release
```bash
npm ci
npm run check:syntax
npm run test:analytics-all
npm run test:instagram-all
npm test
npm run queue:audit
npm run post:dry-run
```
## Inspect operations
```bash
gh variable list
gh run list --workflow social-scheduler.yml --limit 10
gh run list --workflow credential-health.yml --limit 5
gh workflow run credential-health.yml --ref main -f simulate_failure=false
```
## Emergency pause (remote changes)
```bash
gh variable set SOCIAL_SCHEDULE_ENABLED --body false
gh variable set INSTAGRAM_PUBLISHING_ENABLED --body false
```
Use the first for all automatic publishing, the second for all new Instagram publishing attempts. For all new live publishing workflows, use `gh variable set SOCIAL_PUBLISHING_ENABLED --body false`. Running jobs are not retroactively stopped. See recovery runbooks before resuming.

---

# Terminal and setup (macOS)

```bash
pwd
ls -la
cd ~/GitHub/social-scheduler
cd ..
open .
clear
```
`~` is home; `.` current directory; `..` parent. Quote paths with spaces. `Ctrl+C` interrupts foreground commands; it cannot undo a remote action. Up arrow recalls history; avoid putting credentials there.

## Tools
```bash
command -v node npm git gh ffmpeg ffprobe
node --version
npm --version
git --version
gh --version
ffmpeg -version
ffprobe -version
```
If missing and Homebrew is installed: `brew install gh ffmpeg` (install only needed packages). For existing nvm setup:
```bash
nvm install 24
nvm use
npm ci
```
`npm ci` installs from lockfile and replaces node_modules; `npm install` may change the lockfile, so reserve it for deliberate dependency work. `npm run` lists scripts. `npm test` runs Node test discovery.

## Shell syntax
```bash
TARGET_PLATFORM=instagram npm run post:dry-run
npm run analytics:export -- --days=7 --platform=instagram
```
Prefix variables apply to that command only and override .env values. `export NAME=value` persists for the shell session; `unset NAME` clears the shell override (a .env value may still load). `&&` runs the next command only if the first succeeds. `\` at end of a shell line continues the command; no trailing spaces. `$(...)` captures command output. `echo $?` shows the previous command’s exit status. Use `man git`, `git help tag`, `gh workflow run --help`, `npm help run-script` for general help. Not every repository script implements `--help`.

## Files and archives
```bash
mkdir -p media/instagram/home-systems
ls -lh media/instagram
du -sh media/instagram
unzip -l ~/Downloads/social-scheduler-v1.2.0-release-corrections.zip
```
To apply a trusted replacement archive, first back up uncommitted work, inspect entries, then from repo root use `unzip -o ~/Downloads/social-scheduler-v1.2.0-release-corrections.zip -d .`. `-o` overwrites matching files; never extract an unknown archive blindly. `open filename` opens in default app. `cp source destination` copies; `mv source destination` moves and may overwrite; `rm -i filename` prompts before deletion. Avoid `rm -rf` for routine work.

## JSON syntax
```bash
node --input-type=module -e 'import fs from "node:fs"; JSON.parse(fs.readFileSync(process.argv[1],"utf8")); console.log("Valid JSON")' posts/garretts-dev-desk/01_2027.json
npm run queue:audit
```
JSON parsing only checks syntax. Queue audit checks application rules.

---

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

---

# Analytics — all four platforms

Read-only toward publication history and social content. Live mode authenticates and writes local reports. Pull latest history first.
```bash
git pull --ff-only
npm run analytics:export -- --help
npm run analytics:export -- --days=21 --account=garretts_dev_desk --platform=all
```
| Flag | Values / behavior |
|---|---|
| --days=N | Rolling inclusive publication-date window, default 21; positive integer up to 3660 |
| --from=YYYY-MM-DD | Start inclusive; pair with --to, not --days |
| --to=YYYY-MM-DD | End inclusive |
| --platform=VALUE | all (default), threads, bluesky, mastodon, instagram |
| --account=VALUE | all (default), garretts_dev_desk, edge_studio |
| --theme=VALUE | exact normalized theme filter |
| --series=VALUE | exact normalized campaign series filter |
| --preview | No API calls or output files |
| --offline | Metadata-only CSV/JSON; no API requests |
| --quiet | Suppress intermediate progress |
| --help | Usage |

## Examples
```bash
npm run analytics:export -- --days=7
npm run analytics:export -- --days=14 --platform=threads
npm run analytics:export -- --days=21 --platform=bluesky
npm run analytics:export -- --days=30 --platform=mastodon
npm run analytics:export -- --days=21 --platform=instagram
npm run analytics:export -- --from=2027-01-04 --to=2027-01-24 --account=garretts_dev_desk
npm run analytics:export -- --days=21 --series=home_systems_record --account=garretts_dev_desk
npm run analytics:export -- --days=30 --theme=home_organization --platform=instagram
npm run analytics:export -- --days=7 --platform=all --preview
npm run analytics:export -- --days=7 --platform=all --offline
npm run analytics:export -- --days=21 --quiet
open analytics/exports
open analytics/snapshots
```
Filters combine with AND. Date selection uses actual publication dates in Eastern time, not engagement event dates. Each snapshot is cumulative at collection time. Do not sum successive snapshots as independent activity. CSV blanks/JSON null mean unavailable, not zero. One carousel = one row; multi-segment threads can have multiple rows. Four-platform report does not imply every platform has a post in range. Instagram interaction total = likes + comments + shares + saves; others = likes/favorites + replies + reposts/boosts. Compare within platform and similar post ages. Watch-time units/availability need verification; historical missing IDs cannot be recovered from this exporter alone.

## Individual Instagram media diagnostic
```bash
npm run instagram:inspect -- --help
npm run instagram:inspect -- --media-id=YOUR_PUBLISHED_MEDIA_ID --format=image
npm run instagram:inspect -- --media-id=YOUR_PUBLISHED_MEDIA_ID --format=carousel
npm run instagram:inspect -- --media-id=YOUR_PUBLISHED_MEDIA_ID --format=reel
npm run instagram:inspect -- --account=garretts_dev_desk --media-id=YOUR_PUBLISHED_MEDIA_ID
```
Flags: `--media-id` required numeric string, `--account` GDD default or edge_studio, `--format` optional known image/carousel/reel, `--help`. Use `published_posts[].id`, not creation ID. Diagnostics may return nonzero for partial results.

## List Instagram publication IDs
```bash
node --input-type=module <<'JS'
import { loadConfig } from './scripts/shared/config.mjs';
import { loadQueue } from './scripts/shared/storage.mjs';
const q = loadQueue(loadConfig());
if (q.errors.length) throw Error('Queue loading failed');
console.table(q.documents.flatMap(d => d.items.flatMap(p =>
  (p.platforms?.instagram?.published_posts ?? []).map(r => ({
    content_id: p.id, account: p.account, format: p.platforms.instagram.format,
    media_id: r.id, published_at: r.posted_at
  }))));
JS
```
## Check newest consolidated live snapshot
```bash
node --input-type=module <<'JS'
import fs from 'node:fs';
import { CSV_COLUMNS } from './scripts/analytics/metrics.mjs';
const dir = 'analytics/snapshots';
const candidates = fs.readdirSync(dir).filter(n => n.endsWith('.json'))
  .map(n => ({name:n, data:JSON.parse(fs.readFileSync(`${dir}/${n}`, 'utf8'))}))
  .filter(x => x.data.collection_mode === 'live' && x.data.filters?.platform === 'all' && x.data.filters?.account === 'garretts_dev_desk')
  .sort((a,b) => Date.parse(b.data.collected_at)-Date.parse(a.data.collected_at));
if (!candidates.length) throw Error('No matching live snapshot');
const {name,data} = candidates[0];
console.log(name, data.collected_at, 'rows:', data.rows.length);
console.table(['threads','bluesky','mastodon','instagram'].map(platform => {
  const rows = data.rows.filter(r => r.platform === platform);
  return {platform, rows:rows.length, success:rows.filter(r=>r.collection_status==='success').length,
    partial:rows.filter(r=>r.collection_status==='partial').length,
    unavailable:rows.filter(r=>r.collection_status==='unavailable').length,
    error:rows.filter(r=>r.collection_status==='error').length};
}));
const expected = [...CSV_COLUMNS].sort().join('|');
const invalid = data.rows.filter(r=>Object.keys(r).sort().join('|')!==expected);
console.log('Columns:', CSV_COLUMNS.length, 'Invalid rows:', invalid.length);
if (invalid.length) process.exitCode=1;
JS
```
Expected v1.2.0 schema: 52 columns. Verify report freshness, filters and statuses; zero invalid schema rows alone is not proof of API success.

---

# Instagram media preparation and preview

## Prepare files (local writes, no publication)
```bash
npm run instagram:prepare -- --help
npm run instagram:prepare -- image ~/Downloads/slide.png media/instagram/slide.jpg
npm run instagram:prepare -- image ~/Downloads/slide.png media/instagram/square.jpg square
npm run instagram:prepare -- image ~/Downloads/slide.png media/instagram/wide.jpg landscape
npm run instagram:prepare -- reel ~/Downloads/demo.mov media/instagram/demo.mp4
```
Syntax: `image INPUT OUTPUT [portrait|square|landscape]` or `reel INPUT OUTPUT`. Portrait default 1080×1350; square 1080×1080; landscape 1080×566. Reels 1080×1920 H.264, yuv420p, 30 fps, AAC if present. Pads rather than crops. Refuses overwrite. Inspect results visually.

```bash
mkdir -p media/instagram/home-systems
for input in "$HOME"/Downloads/gdd-carousel/*.png; do
  [ -f "$input" ] || continue
  name="$(basename "$input" .png)"
  npm run instagram:prepare -- image "$input" "media/instagram/home-systems/${name}.jpg" portrait || break
done
```
## Inspect encoding
```bash
ffprobe -v error -show_streams -show_format -of json media/instagram/demo.mp4
ffprobe -v error -show_entries stream=width,height,codec_name -of json media/instagram/slide.jpg
ls -lh media/instagram
du -sh media/instagram
open media/instagram
```
## Offline example previews
```bash
npm run instagram:preview -- --help
npm run instagram:preview -- --file=examples/instagram/single-image.json
npm run instagram:preview -- --file=examples/instagram/carousel.json
npm run instagram:preview -- --file=examples/instagram/reel.json
npm run instagram:preview -- --file=examples/instagram/carousel.json --post-id=gdd-instagram-example-carousel-001
```
| Flag | Meaning |
|---|---|
| --file=PATH | required JSON array in examples/instagram/ |
| --post-id=ID | optional exact content ID |
| --repository=OWNER/REPO | optional public URL generation; pair with ref |
| --ref=SHA | full 40-character commit SHA |
| --help | usage |

For active queue entries use targeted `post:dry-run`, not `instagram:preview`.

## Public media URLs
```bash
REPO="$(gh repo view --json nameWithOwner --jq '.nameWithOwner')"
SHA="$(git rev-parse HEAD)"
npm run instagram:preview -- --file=examples/instagram/carousel.json --repository="$REPO" --ref="$SHA"
curl --head --fail --silent --show-error "https://raw.githubusercontent.com/$REPO/$SHA/media/instagram/example-image.jpg"
```
Use pushed commit and actual paths. HTTP 200 is evidence of public access, not Meta ingestion success. Never commit private or unreleased assets unintentionally.

## Synthetic test assets (only if needed; do not publish these)
```bash
mkdir -p media/instagram
ffmpeg -hide_banner -loglevel error -n -f lavfi \
  -i 'color=c=0x61745F:s=1080x1350' -frames:v 1 -c:v mjpeg \
  -q:v 2 -threads 1 -update 1 media/instagram/example-image.jpg
ffmpeg -hide_banner -loglevel error -n -f lavfi \
  -i 'color=c=0x293D38:s=1080x1920:r=30' \
  -f lavfi -i 'anullsrc=r=48000:cl=stereo' -t 5 \
  -c:v libx264 -preset fast -crf 23 -pix_fmt yuv420p \
  -c:a aac -b:a 128k -movflags +faststart media/instagram/example-reel.mp4
```
`-n` refuses overwrite; `-t 5` limits video to 5 seconds. Scheduler policy: JPEG ≤8 MB, width 320–1440, 4:5–1.91:1; carousel 2–10 matching images; MP4 Reel ≤40 MiB, 3–900 s, 23–60 fps, H.264; caption ≤2200 UTF-16 units, ≤5 hashtags. These are repository compatibility limits, not an exhaustive description of Meta's API. Run preview after preparing.

---

# Credentials and token maintenance

## Local verification
```bash
npm run credentials:check
npm run credentials:check -- --account=all
npm run credentials:check -- --account=edge_studio --platform=threads
npm run credentials:check -- --purpose=publishing
npm run credentials:check -- --purpose=analytics
npm run credentials:check -- --platform=instagram --purpose=analytics
npm run credentials:production
```
| Flag | Values (local check) | Default |
|---|---|---|
| --account | all, garretts_dev_desk, edge_studio | garretts_dev_desk |
| --platform | all, threads, bluesky, mastodon, instagram | all |
| --purpose | all, publishing, analytics | all |
No --help in current health argument parser. Production command takes no documented flags and checks enabled accounts/platforms. Local checks verify local credentials, not GitHub Secrets. Identity checks do not prove every publishing scope. Bluesky uses a login session; analytics is public. Never share token output.

## Threads authorization
Use your existing Meta app and exact registered redirect URI. Obtain authorization code with correct scopes, then:
```bash
npm run tokens:get
```
Publishing scope: `threads_basic,threads_content_publish`; analytics scope: `threads_basic,threads_manage_insights`. Historical URL template (verify current Meta docs and your app settings before reuse):
```text
https://threads.com/oauth/authorize?client_id=YOUR_APP_ID&redirect_uri=URL_ENCODED_REDIRECT_URI&scope=threads_basic%2Cthreads_content_publish&response_type=code
```
Replace scope for analytics; URL-encode redirect URI. The helper reads THREADS_APP_ID/SECRET/REDIRECT_URI and optionally AUTH_CODE/SHORT_LIVED_TOKEN, prompts interactively, and verifies identity. Do not paste tokens into Git or notes. Update local .env separately and set GitHub publishing secret via prompt:
```bash
gh secret set THREADS_GARRETTS_DEV_DESK_ACCESS_TOKEN
```
For Edge use THREADS_EDGE_STUDIO_ACCESS_TOKEN. Local analytics token uses `_ANALYTICS_ACCESS_TOKEN` suffix. Do not add analytics tokens to publishing workflows.

## Threads renewal (remote writes when enabled)
```bash
gh workflow run refresh-threads-tokens.yml --ref main -f refresh_tokens=false
```
False is not a live renewal. To actually renew (requires variable THREADS_TOKEN_REFRESH_ENABLED=true and valid credentials/PAT):
```bash
gh workflow run refresh-threads-tokens.yml --ref main -f refresh_tokens=true
```
Local `REFRESH_THREADS_TOKENS=false npm run tokens:refresh` is a safe disabled check. `REFRESH_THREADS_TOKENS=true npm run tokens:refresh` is an advanced live operation that needs GITHUB_REPOSITORY, THREADS_SECRET_UPDATE_PAT and current account tokens; writes GitHub Secrets. Prefer existing workflow. Local .env is not updated by GitHub renewal. Sunday 06:17 Eastern per YAML.

## Instagram Unified Login (your working flow)
```bash
npm run tokens:instagram:get -- --purpose=combined --mode=existing-token
npm run tokens:instagram:get -- --account=garretts_dev_desk --purpose=analytics --mode=existing-token
npm run tokens:instagram:get -- --purpose=publishing --mode=existing-token
```
| Flag | Values | Parser default |
|---|---|---|
| --account | garretts_dev_desk, edge_studio | garretts_dev_desk |
| --purpose | publishing, analytics, combined | combined |
| --mode | oauth, short-lived, existing-token | oauth |
Unified Login requires **existing-token**, using a dashboard-issued token with assigned assets. Other modes are legacy alternatives and are not appropriate for the working Unified Login setup. Verify with local health checks; use same verified API version. Do not attempt legacy refresh endpoints on system-user tokens.
```bash
gh secret set INSTAGRAM_GDD_USER_ID
gh secret set INSTAGRAM_GDD_USERNAME
gh secret set INSTAGRAM_GDD_ACCESS_TOKEN
```
Use [Meta Access Token Debugger](https://developers.facebook.com/tools/debug/accesstoken/) to confirm validity and expiration. Record `never` only when verified no fixed expiration. Revocation remains possible. Separate local analytics token explicitly required even if the same combined token is used in both slots.

## Bluesky and Mastodon recovery
Bluesky: create a replacement app password in account settings (not main password), update local .env and `gh secret set BLUESKY_GDD_APP_PASSWORD`. Check identifier and account. Mastodon: verify correct instance and token scopes; replace revoked credential, `gh secret set MASTODON_GDD_ACCESS_TOKEN`. Edge equivalents use EDGE. Publishing and analytics credentials are separate where configured.

## Production health
```bash
gh workflow run credential-health.yml --ref main -f simulate_failure=false
gh run list --workflow credential-health.yml --limit 5
```
Intentional notification test (fails by design, no social API calls):
```bash
gh workflow run credential-health.yml --ref main -f simulate_failure=true
```
Then run normal check again. Schedule: 12:37 UTC daily (7:37 EST / 8:37 EDT). Warnings or failures make the workflow fail. Expiration metadata is manually maintained, not live verification. See environment reference for names.

---

# GitHub CLI — workflows, controls and secrets

## Setup and inspection
```bash
gh auth status
gh repo view
gh repo view --web
gh workflow list
gh workflow view social-scheduler.yml
gh run list --limit 10
gh run list --workflow social-scheduler.yml --limit 10
gh run list --workflow tests.yml --commit YOUR_COMMIT_SHA --limit 5
```
If not authenticated use `gh auth login` interactively. Never print the auth token. All commands target the current repo unless `--repo OWNER/REPO` is supplied.

## Run details
```bash
gh run view RUN_ID
gh run view RUN_ID --web
gh run view RUN_ID --log-failed
gh run watch RUN_ID --exit-status
```
Find ID from run list. A convenient read-only query:
```bash
gh run list --workflow credential-health.yml --limit 5 --json databaseId,status,conclusion,createdAt,headSha
```
`gh run cancel RUN_ID` cancels a run, but a live write may already have succeeded. `gh run rerun RUN_ID --failed` is appropriate for some CI failures, NOT a blind publishing recovery. `gh run download RUN_ID -n ARTIFACT_NAME -D ~/Downloads/scheduler-recovery` retrieves an available artifact; inspect before merging history.

## Workflow dispatch commands
```bash
gh workflow run tests.yml --ref main
gh workflow run credential-health.yml --ref main -f simulate_failure=false
gh workflow run refresh-threads-tokens.yml --ref main -f refresh_tokens=false
gh workflow run social-scheduler.yml --ref main -f platform=all -f account=garretts_dev_desk -f dry_run=true -f allow_late_posts=false -f execution_source=manual
```
For live targeted publishing see Queue and Publishing. `--ref main` selects branch, `-f` sends string form inputs, `--limit` controls list size. Do not fabricate a Cloudflare dispatch timestamp or use cloudflare source for manual publishing.

## Repository variables (remote changes)
```bash
gh variable list
gh variable get SOCIAL_SCHEDULE_ENABLED
```
| Variable | Normal value if feature intended | Effect of false |
|---|---|---|
| SOCIAL_PUBLISHING_ENABLED | true | blocks new live publishing jobs |
| SOCIAL_SCHEDULE_ENABLED | true | blocks automatic live publishing |
| INSTAGRAM_PUBLISHING_ENABLED | true | blocks new Instagram writes |
| INSTAGRAM_AUTOMATION_ENABLED | true | restricts Instagram to targeted manual dispatch if publishing enabled |
| THREADS_TOKEN_REFRESH_ENABLED | true | prevents live Threads renewal |
| SOCIAL_CREDENTIAL_HEALTH_ENABLED | true | disables scheduled health checks, manual still works |
Examples (run only desired change):
```bash
gh variable set SOCIAL_SCHEDULE_ENABLED --body false
gh variable set SOCIAL_SCHEDULE_ENABLED --body true
gh variable set SOCIAL_PUBLISHING_ENABLED --body false
gh variable set INSTAGRAM_AUTOMATION_ENABLED --body false
gh variable set INSTAGRAM_PUBLISHING_ENABLED --body false
gh variable set THREADS_TOKEN_REFRESH_ENABLED --body false
gh variable set SOCIAL_CREDENTIAL_HEALTH_ENABLED --body true
```
Restore desired values individually after recovery. Switches don't cancel already-running jobs. Config-level enabled switches also apply.

## Expiration metadata
```bash
gh variable set GITHUB_DISPATCH_PAT_EXPIRES_AT
gh variable set THREADS_SECRET_UPDATE_PAT_EXPIRES_AT
gh variable set INSTAGRAM_GDD_TOKEN_EXPIRES_AT
```
Enter actual ISO timestamp or verified `never` for applicable token. Never put token values in variables. Update on rotation.

## Secrets
```bash
gh secret list
gh secret set INSTAGRAM_GDD_ACCESS_TOKEN
```
Interactive prompt avoids command history exposure. Secret list exposes names only, not values. Do not delete or rotate a working credential casually. For a complete name reference see Environment and Configuration. GitHub Actions notification preferences: https://github.com/settings/notifications

---

# Cloudflare Worker operations

Worker dispatches GitHub Actions; it does not publish directly. Work from repo root.
```bash
npm run test:cloudflare
npx wrangler whoami
npm run cloudflare:tail
```
Tail streams logs; Ctrl+C stops viewing, not the worker. If needed `npx wrangler login` authenticates interactively.

## Deploy (remote change)
```bash
npm run cloudflare:deploy
```
Equivalent `npx wrangler deploy --config cloudflare/scheduler-trigger/wrangler.jsonc`. Use only when Worker or config changes, not for ordinary queue or analytics edits. Check diff and tests first.

## Rotate dispatch PAT (remote secret write)
```bash
npx wrangler secret list --config cloudflare/scheduler-trigger/wrangler.jsonc
npx wrangler secret put GITHUB_DISPATCH_PAT --config cloudflare/scheduler-trigger/wrangler.jsonc
```
Use fine-grained GitHub PAT scoped to scheduler repository with Actions write and required metadata read. Enter via prompt; update expiration metadata separately. Verify actual dispatch and downstream workflow before revoking previous token.

## Modes and timing
`cloudflare/scheduler-trigger/wrangler.jsonc` variable SCHEDULER_MODE: disabled (no dispatch), preview (dry-run dispatch), live. Changing file requires deploy. Usually pause automatic live publishing via GitHub variable instead; no redeploy necessary. Worker checks every minute, normally 33 dispatch slots/day. Morning 5-min intervals from 09:17; midday 10-min from 12:07; afternoon 5-min from 15:02; evening 10-min from 18:07. End windows exclusive. Freshness limit Worker 2 min, workflow 15 min. No guaranteed exact publish time or exactly-once dispatch.

## Troubleshoot
```bash
npm run cloudflare:tail
gh run list --workflow social-scheduler.yml --limit 10
gh variable list
```
If Worker logs accepted dispatch but no publication, investigate workflow guard, run queue/concurrency, time windows, account/platform enablement, credentials, media, and queue state. Do not assume accepted dispatch = successful publication.

---

# Tests, CI and troubleshooting

## Full release gate
```bash
nvm use
npm ci
npm run check:syntax
npm run test:analytics-all
npm run test:instagram-all
npm run test:credentials
npm run test:production-credentials
npm run test:cloudflare
npm test
npm run queue:audit
npm run post:dry-run
```
Final correction package baseline: 262 analytics tests, 49 Instagram analytics tests, 714 total mocked regression tests in previous review. Counts can change; zero unexpected failures is the criterion. Actual Node 24 + real dependency tests and live analytics are the release gates.

## Focused tests
```bash
npm run test:foundation
npm run test:shared
npm run test:engine
npm run test:threads
npm run test:threads-auth
npm run test:bluesky
npm run test:mastodon
npm run test:instagram-auth
npm run test:instagram-media
npm run test:instagram-content
npm run test:instagram
npm run test:instagram-analytics
npm run test:analytics
npm run test:analytics-threads
npm run test:analytics-bluesky
npm run test:analytics-mastodon
npm run test:analytics-integration
node --test tests/instagram-engine.test.mjs
```
## Debug individual cases
```bash
node --check scripts/analytics/platforms/instagram.mjs
bash -n scripts/instagram/prepare-media.sh
node --test --test-name-pattern='Carousel' tests/instagram-analytics.test.mjs
node --test --test-reporter=spec tests/analytics-integration.test.mjs
```
Name pattern is regex and case-sensitive unless specified; a filtered run doesn't prove full coverage. Use `node --help` for Node runner flags. `npm run test:analytics-all` includes Instagram analytics even though its filename begins instagram-. Full tests are designed to mock external APIs; live checks are separate.

## Inspect code paths
```bash
git grep -n 'METRIC_FIELDS' -- scripts tests
git grep -n 'instagram' -- scripts/shared config .github/workflows
git diff -- scripts/analytics/
git log -5 --oneline
```
Keep platform-specific API metric lists separate from shared row schema. Do not change expected tests merely to force green; establish whether code or fixture is wrong.

## Common failures
| Symptom | First check |
|---|---|
| npm ci fails | Node 24, lockfile consistency, network |
| FFprobe unavailable | brew install ffmpeg; PATH |
| 401 / Meta 190 | local vs production credential validity |
| 403 | permissions / assigned account |
| 429 | stop requests, rate limits; avoid repeated export |
| Meta 100 | unsupported field, ID, URL or metric; use diagnostic |
| Instagram report has no metrics | inspect media ID and failure stage; check Unified Login mode |
| No rows | dates, filters, pulled history, missing remote IDs |
| Wrong caption | check metadata provenance; Unified Login fallback may use queue |
| Git push rejected | fetch and reconcile; never force-push publication history |

---

# Git — daily source control

## Inspect before editing
```bash
git status -sb
git branch --show-current
git remote -v
git log -5 --oneline
git fetch origin
git pull --ff-only
```
Fast-forward only refuses divergence. Scheduler workflows may advance main with publication history. If local changes or divergence, do not force-push. Review both sides.

## Review and stage
```bash
git status --short
git diff
git diff --stat
git diff -- scripts/analytics/
git add -- scripts/analytics/metrics.mjs tests/analytics.test.mjs
git add -- docs/ README.md CHANGELOG.md
git diff --cached
git diff --cached --stat
git diff --cached --name-only
```
`git add -p` stages selected hunks interactively. `git add -A` stages all changes including deletions; only after reviewing everything. Prefer exact paths for queue/media or release changes. `git restore --staged -- PATH` unstages without discarding working changes. Avoid `git restore PATH` unless deliberately discarding edits. `git diff` excludes staged changes; `--cached` shows staged changes. Untracked files appear in status, not normal diff.

## Commit and push
```bash
git commit -m "Describe the change"
git status -sb
git log -1 --oneline
git push origin main
```
Check branch first. Capture SHA via `git rev-parse HEAD`. Push only intended commits. A commit does not include files added to staging after that commit.

## Forgot files in a commit
If already pushed, prefer a new commit:
```bash
git add -- PATH_TO_MISSING_FILE
git diff --cached --name-only
git commit -m "Include missing release files"
git push origin main
```
If not pushed and not tagged, `git commit --amend --no-edit` after staging can include missing files; changes commit SHA. Do not amend a published shared commit casually. Verify release tag target separately.

## Divergence and branches
```bash
git fetch origin
git log --oneline --left-right HEAD...origin/main
git diff HEAD..origin/main -- posts/
```
For clean working tree with local unpublished commits, `git rebase origin/main` can reconcile after review. Resolve conflicts carefully: preserve confirmed remote publication IDs and state; `git add -- PATH`, `git rebase --continue`; `git rebase --abort` returns to pre-rebase state. Never blindly choose one entire queue file. If unsure, create a backup branch before reconciling: `git branch backup/pre-reconcile`. Do not rebase public history or force-push main.

```bash
git switch -c feature/example-change
git push -u origin feature/example-change
git switch main
```
Optional branch workflow for development. Production workflow is main-only.

## Temporary work and privacy
```bash
git stash push -u -m "WIP before sync"
git stash list
git stash show --stat stash@{0}
git stash apply stash@{0}
```
Apply leaves stash intact; drop only after confirming recovery. Stashes may contain sensitive tracked/untracked content; don't stash actual credentials deliberately. Ignored files normally excluded unless using -a.

```bash
git check-ignore -v .env analytics/exports/ analytics/snapshots/
git ls-files -- .env 'analytics/**'
git status --ignored --short analytics/
```
If secret was committed, rotate/revoke immediately; ignoring or deleting file does not remove history. For accidentally tracked nonsecret generated files, `git rm --cached -- PATH` stops tracking but retains local file; review and commit. Never use broad destructive resets or force pushes as a routine fix.

---

# Git tags and GitHub releases

## Release preparation
Run tests, live analytics verification, credential checks, queue audit, privacy checks. Update README/CHANGELOG/docs and package versions if needed. For next version (example only):
```bash
npm version 1.3.0 --no-git-tag-version
```
Updates package and lock without automatic tag/commit; do not rerun for current v1.2.0 if already correct. Review staging, commit and push. Record intended release SHA rather than relying on moving main.

## Create retroactive annotated tag
Actual v1.2.0 release SHA supplied by Garrett: `374175c8c01023c023cfa3a7e04269aa15efb9af`.
```bash
git fetch origin
git show --no-patch 374175c8c01023c023cfa3a7e04269aa15efb9af
git tag -l v1.2.0
git ls-remote --tags origin refs/tags/v1.2.0
```
Only if tag absent and commit correct:
```bash
git tag -a v1.2.0 374175c8c01023c023cfa3a7e04269aa15efb9af \
  -m "Social Scheduler v1.2.0 - Instagram and Production Monitoring"
git rev-parse 'v1.2.0^{commit}'
git show --no-patch v1.2.0
git push origin v1.2.0
```
For future release, capture `RELEASE_COMMIT="$(git rev-parse HEAD)"` after final commit; tag that SHA after CI. Annotated tags contain message and metadata; lightweight tags are just references. Prefer annotated tags. Tags are separate from branch pushes. Pushing main does not automatically push tags.

## Inspect tags and CI
```bash
git tag --list
git tag --sort=-version:refname
git ls-remote --tags origin
gh run list --workflow tests.yml --commit 374175c8c01023c023cfa3a7e04269aa15efb9af --limit 5
```
## GitHub release
```bash
gh release create v1.2.0 --verify-tag \
  --title "Social Scheduler v1.2.0 - Instagram and Production Monitoring" \
  --notes-file V1.2.0-RELEASE-NOTES.md
gh release view v1.2.0 --web
gh release list
```
Notes file must exist; otherwise use GitHub UI or write notes file. `--verify-tag` requires existing remote tag. `gh release edit v1.2.0 --notes-file V1.2.0-RELEASE-NOTES.md` updates notes without changing commit. For draft release use `--draft` on create and publish later.

## Wrong tag (exception only)
If tag exists but points to wrong commit, first inspect local and remote tag and GitHub release. For a public release prefer a new patch version (v1.2.1) instead of rewriting history. For an unpublished or explicitly coordinated correction only:
```bash
git tag -d v1.2.0
git push origin --delete refs/tags/v1.2.0
```
These delete tag references, not branch commits; remote deletion impacts users and may affect release metadata. Do not run for an already correct tag. If a GitHub release exists, review it separately before removing/recreating tag. Then recreate annotated tag at correct SHA and push. Never use force-push tags as default. If tag was deleted on GitHub but remains local, remove stale local tag only after verifying. Avoid deleting releases unnecessarily.

---

# Legacy migration, bank conversion and backups

These are one-time maintenance tools, not routine publishing steps. Preview first, back up, pause automation if modifying active queue.

## Legacy repos
```bash
npm run migrate:media
npm run migrate:posts
```
Defaults: sibling ~/GitHub/threads-scheduler and bluesky-scheduler (relative to scheduler repo). Override trusted source paths:
```bash
THREADS_REPO_DIR="$HOME/GitHub/threads-scheduler" BLUESKY_REPO_DIR="$HOME/GitHub/bluesky-scheduler" npm run migrate:posts
```
Apply only after review:
```bash
APPLY_MIGRATION=true npm run migrate:media
APPLY_MIGRATION=true npm run migrate:posts
```
No blind overwrite; conflicts reported. Preserve original history; no invented IDs. Migration is not continuous synchronization. Do not rerun just to recover old analytics.

## Bank conversion
```bash
npm run bank:convert
npm run bank:convert -- --platforms=threads,bluesky
npm run bank:convert -- --platforms=threads,bluesky,mastodon
```
Preview by default. `--platforms` accepts comma-separated subset of threads,bluesky,mastodon; default all three, Instagram intentionally unsupported. `--apply` writes converted bank entries and creates backups. Example:
```bash
npm run bank:convert -- --platforms=threads,bluesky --apply
```
Bank is outside active posts; conversion is not publication. Review outputs and backups in ~/scheduler-backups, then audit any entries moved to queue.

## Git backup
```bash
mkdir -p ~/scheduler-backups
git bundle create ~/scheduler-backups/social-scheduler.bundle --all
git bundle verify ~/scheduler-backups/social-scheduler.bundle
```
Bundle contains committed refs, not untracked/ignored files. Use unique filenames if retaining multiple backups. Back up local analytics separately to a private location; avoid copying secrets to unsecured archives. To restore a bundle into a separate folder: `git clone ~/scheduler-backups/social-scheduler.bundle ~/GitHub/social-scheduler-recovery`. Never overwrite the active repo during recovery.

---

# Recovery runbooks

## Failed publishing or password change
1. Pause affected automation (GitHub controls) and inspect active runs. Do not assume cancellation undoes remote writes.
2. Pull latest publication history safely; inspect logs and queue state. Verify actual platform profile.
3. Run local credential check for affected platform; use production workflow to check GitHub Secrets. Replace only invalid credentials, update expiration metadata if applicable.
4. Run queue audit and targeted dry-run. Only requeue after proving no publication occurred. Preserve platform overrides and unrelated states.
5. Target a single due post manually; explicitly set allow_late_posts true only if intended. Verify remote post and persisted ID, then resume automation.

| State | What to do |
|---|---|
| queued | eligible when due; check controls/windows |
| missed | reschedule or explicitly restore queued after verification; late override alone doesn't revive it |
| error | inspect failure stage; don't reset if publication may have occurred |
| publishing | interrupted run; reconcile first |
| partial | preserve confirmed segments; manually reconcile remaining content |
| uncertain | do not automatically retry; check remote and pending evidence |
| posted | retain history; no repost for missing metrics |

## Instagram container inspection (read-only)
```bash
node --env-file=.env --input-type=module <<'JS'
import { requestInstagramGraph, getInstagramCredentials } from './scripts/shared/instagram-api.mjs';
const containerId = 'REPLACE_WITH_CONTAINER_ID';
const c = getInstagramCredentials('garretts_dev_desk', {purpose:'publishing'});
const r = await requestInstagramGraph({endpoint:containerId, accessToken:c.accessToken,
  apiVersion:c.apiVersion, authMode:c.authMode, params:{fields:'id,status_code'}});
console.log({id:r.id,status_code:r.status_code});
JS
```
If PUBLISHED, reconcile actual media ID; never substitute creation ID for published media ID. A failed container read does not prove no post exists.

## History push failure
Inspect workflow logs and recovery artifact if available. Download to separate directory, compare with current remote history, preserve confirmed IDs and timestamps. Commit reconciled history, not a stale entire queue. Never rerun publication simply because persistence failed.

## Analytics failure
```bash
npm run credentials:check -- --platform=instagram --purpose=analytics
npm run instagram:inspect -- --media-id=YOUR_PUBLISHED_MEDIA_ID --format=reel
npm run analytics:export -- --days=21 --platform=instagram --preview
npm run analytics:export -- --days=21 --platform=instagram --offline
```
If preview finds rows and offline schema is valid, investigate live API separately. A partial result with valid metrics is not the same as error/no metrics. Respect rate limits. Older Bluesky posted entries without AT URIs cannot be collected; do not requeue them. Preserve null vs zero.

## Credential expiry / Cloudflare failure
Check expiration metadata and actual issuer status, rotate credential via prompt, update metadata, verify health workflow and actual dispatch. A healthy daily check is not continuous monitoring. Scheduled health failures can be transient; don't automatically regenerate all tokens.

---

# Complete npm script inventory

All 41 scripts in the final correction package. Invocation and underlying command are exact; see related topic notes for flags and effects.

| Invocation | Underlying command |
|---|---|
| `npm run post:due` | `node --env-file-if-exists=.env scripts/post_due.mjs` |
| `npm run post:dry-run` | `DRY_RUN=true node --env-file-if-exists=.env scripts/post_due.mjs` |
| `npm run tokens:get` | `node --env-file-if-exists=.env scripts/auth/get_threads_token.mjs` |
| `npm run tokens:refresh` | `node --env-file-if-exists=.env scripts/auth/refresh_threads_tokens.mjs` |
| `npm test` | `node --test` |
| `npm run test:foundation` | `node --test tests/foundation.test.mjs` |
| `npm run test:shared` | `node --test tests/shared.test.mjs` |
| `npm run test:engine` | `node --test tests/engine.test.mjs` |
| `npm run test:bluesky` | `node --test tests/bluesky.test.mjs` |
| `npm run test:threads` | `node --test tests/threads.test.mjs` |
| `npm run test:threads-auth` | `node --test tests/threads-auth.test.mjs` |
| `npm run test:mastodon` | `node --test tests/mastodon.test.mjs` |
| `npm run check:syntax` | `find scripts tests -type f -name '*.mjs' -exec sh -c 'for file do node --check "$file" \|\| exit 1; done' sh {} +` |
| `npm run migrate:media` | `node scripts/migration/merge_media.mjs` |
| `npm run migrate:posts` | `node scripts/migration/migrate_posts.mjs` |
| `npm run queue:audit` | `node scripts/audit_queue.mjs` |
| `npm run bank:convert` | `node scripts/utilities/convert_bank.mjs` |
| `npm run test:cloudflare` | `node --test tests/cloudflare-trigger.test.mjs` |
| `npm run cloudflare:deploy` | `wrangler deploy --config cloudflare/scheduler-trigger/wrangler.jsonc` |
| `npm run cloudflare:tail` | `wrangler tail --config cloudflare/scheduler-trigger/wrangler.jsonc` |
| `npm run analytics:export` | `node --env-file-if-exists=.env scripts/analytics/export_insights.mjs` |
| `npm run test:analytics` | `node --test tests/analytics.test.mjs` |
| `npm run test:analytics-threads` | `node --test tests/analytics-threads.test.mjs` |
| `npm run test:analytics-bluesky` | `node --test tests/analytics-bluesky.test.mjs` |
| `npm run test:analytics-mastodon` | `node --test tests/analytics-mastodon.test.mjs` |
| `npm run test:analytics-integration` | `node --test tests/analytics-integration.test.mjs` |
| `npm run test:analytics-all` | `node --test tests/analytics*.test.mjs tests/instagram-analytics.test.mjs` |
| `npm run tokens:instagram:get` | `node --env-file-if-exists=.env scripts/auth/get_instagram_token.mjs` |
| `npm run credentials:check` | `node --env-file-if-exists=.env scripts/auth/check_credentials.mjs` |
| `npm run test:instagram-auth` | `node --test tests/instagram-auth.test.mjs` |
| `npm run test:credentials` | `node --test tests/credentials.test.mjs` |
| `npm run instagram:prepare` | `bash scripts/instagram/prepare-media.sh` |
| `npm run instagram:preview` | `node scripts/instagram/preview.mjs` |
| `npm run test:instagram-media` | `node --test tests/instagram-media.test.mjs` |
| `npm run test:instagram-content` | `node --test tests/instagram-content.test.mjs` |
| `npm run test:instagram-all` | `node --test tests/instagram*.test.mjs` |
| `npm run test:instagram` | `node --test tests/instagram.test.mjs` |
| `npm run credentials:production` | `node --env-file-if-exists=.env scripts/auth/check_production_credentials.mjs` |
| `npm run test:production-credentials` | `node --test tests/production-credentials.test.mjs` |
| `npm run instagram:inspect` | `node --env-file-if-exists=.env scripts/analytics/inspect_instagram.mjs` |
| `npm run test:instagram-analytics` | `node --test tests/instagram-analytics.test.mjs` |

Use `npm run` to list scripts in your current checkout. Avoid running the inventory as a batch: some commands can publish, rotate secrets, deploy or modify files.

---

# Environment and configuration reference

## Local vs remote
`.env` holds private local settings; `.env.example` is a public template. GitHub Actions receives explicit secret mappings and repository variables. Cloudflare stores only dispatch PAT. Never copy actual values into this notebook.

## Scheduler defaults and overrides
See Queue and Publishing for runtime environment flags. Source configuration files: `config/scheduler.json` (windows, limits, enabled platforms, paths), `config/accounts.json` (account enablement and credential env mappings), `.github/workflows/social-scheduler.yml` (workflow controls). Supplied config max lateness = 1500 minutes; .env.example = 60. Verify intentional effective policy. `DRY_RUN=true` is the safe local default. GitHub workflow late override default is true in archive, so explicitly use false. `INSTAGRAM_AUTH_MODE=unified_login`; use verified `INSTAGRAM_API_VERSION` (workflow source v25.0).

## Credential names (no values)
| Platform | GDD publishing credentials | Edge equivalents |
|---|---|---|
| Threads | THREADS_GARRETTS_DEV_DESK_USER_ID, THREADS_GARRETTS_DEV_DESK_ACCESS_TOKEN | THREADS_EDGE_STUDIO_USER_ID, THREADS_EDGE_STUDIO_ACCESS_TOKEN |
| Bluesky | BLUESKY_GDD_IDENTIFIER, BLUESKY_GDD_APP_PASSWORD | BLUESKY_EDGE_IDENTIFIER, BLUESKY_EDGE_APP_PASSWORD |
| Mastodon | MASTODON_GDD_INSTANCE_URL, MASTODON_GDD_ACCESS_TOKEN | MASTODON_EDGE_INSTANCE_URL, MASTODON_EDGE_ACCESS_TOKEN |
| Instagram | INSTAGRAM_GDD_USER_ID, INSTAGRAM_GDD_USERNAME, INSTAGRAM_GDD_ACCESS_TOKEN | INSTAGRAM_EDGE_USER_ID, INSTAGRAM_EDGE_USERNAME, INSTAGRAM_EDGE_ACCESS_TOKEN |

Local analytics: THREADS_GARRETTS_DEV_DESK_ANALYTICS_ACCESS_TOKEN, THREADS_EDGE_STUDIO_ANALYTICS_ACCESS_TOKEN, MASTODON_GDD_ANALYTICS_ACCESS_TOKEN, MASTODON_EDGE_ANALYTICS_ACCESS_TOKEN, INSTAGRAM_GDD_ANALYTICS_ACCESS_TOKEN, INSTAGRAM_EDGE_ANALYTICS_ACCESS_TOKEN. Bluesky requires no analytics secret. Edge Instagram is disabled in baseline; enable only after configuring and testing.

Local Threads authorization: THREADS_APP_ID, THREADS_APP_SECRET, THREADS_REDIRECT_URI, THREADS_AUTH_CODE, THREADS_SHORT_LIVED_TOKEN. Instagram authorization template: INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET, INSTAGRAM_LOGIN_CONFIG_ID, INSTAGRAM_REDIRECT_URI; not all required for existing-token Unified Login. Infrastructure: THREADS_SECRET_UPDATE_PAT (GitHub Secret), GITHUB_DISPATCH_PAT (Worker Secret).

Expiration metadata: INSTAGRAM_GDD_TOKEN_EXPIRES_AT, INSTAGRAM_GDD_ANALYTICS_TOKEN_EXPIRES_AT (local), corresponding EDGE names if configured; GITHUB_DISPATCH_PAT_EXPIRES_AT, THREADS_SECRET_UPDATE_PAT_EXPIRES_AT. GitHub health workflow reads publishing/infrastructure metadata variables only. Use actual dates, not sample values.

## Check effective config without printing secrets
```bash
node --input-type=module <<'JS'
import { loadConfig } from './scripts/shared/config.mjs';
const c=loadConfig();
console.log(c.scheduler.scheduler);
console.table(Object.entries(c.scheduler.platforms).map(([platform,s])=>({platform,enabled:s.enabled})));
console.table(Object.entries(c.accounts.accounts).flatMap(([account,a])=>
  Object.entries(a.platforms).map(([platform,p])=>({account,platform,account_enabled:a.enabled,platform_enabled:p.enabled}))));
JS
```
This displays configuration, not loaded secret values. For actual local env check only nonsecret runtime fields:
```bash
node --env-file-if-exists=.env -e 'for(const k of ["DRY_RUN","TARGET_PLATFORM","TARGET_ACCOUNT","TARGET_POST_ID","MAX_LATENESS_MINUTES","ALLOW_LATE_POSTS","INSTAGRAM_PUBLISHING_ENABLED"]) console.log(k, process.env[k] ?? "(unset)")'
```
Avoid `env`, `printenv` without specific safe names, or `cat .env` in shared logs. `git check-ignore -v .env` checks ignore policy; `git ls-files .env` checks tracking separately.
