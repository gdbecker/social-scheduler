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
