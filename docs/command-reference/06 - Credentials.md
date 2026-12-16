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
