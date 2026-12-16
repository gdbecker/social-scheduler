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
