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
