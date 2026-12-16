Check local credentials
npm run credentials:check

Check local publishing credentials
npm run credentials:check -- --purpose=publishing

Check Instagram credentials
npm run credentials:check -- --platform=instagram

Run production-style checks locally
npm run credentials:production

Verify actual GitHub production credentials
gh workflow run credential-health.yml --ref main -f simulate_failure=false

Inspect recent production health runs
gh run list --workflow credential-health.yml --limit 5

Enable daily monitoring
gh variable set SOCIAL_CREDENTIAL_HEALTH_ENABLED --body true

Disable daily monitoring
gh variable set SOCIAL_CREDENTIAL_HEALTH_ENABLED --body false

Inspect operational variables
gh variable list