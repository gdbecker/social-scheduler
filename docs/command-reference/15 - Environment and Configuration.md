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
