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
