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
