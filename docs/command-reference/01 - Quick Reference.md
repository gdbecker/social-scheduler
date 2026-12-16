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
