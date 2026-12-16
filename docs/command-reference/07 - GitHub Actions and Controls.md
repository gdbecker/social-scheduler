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
