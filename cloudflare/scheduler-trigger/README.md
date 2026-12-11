
# Social Scheduler — Cloudflare Trigger

A lightweight Cloudflare Worker responsible for requesting scheduled
Social Scheduler GitHub Actions executions.

## Architecture

Cloudflare provides the scheduling trigger.

GitHub Actions continues to execute the publishing engine, manage
social media credentials, and persist publication history.

The Worker does not publish content directly.

## Schedule

The Worker runs once per minute and evaluates dispatch opportunities
using the America/New_York timezone.

| Window | Start | End | Interval |
| --- | --- | --- | --- |
| Morning | 09:17 | 10:00 | 5 minutes |
| Midday | 12:07 | 13:00 | 10 minutes |
| Afternoon | 15:02 | 16:00 | 5 minutes |
| Evening | 18:07 | 19:00 | 10 minutes |

Window end times are exclusive.

The Worker normally requests 33 daily GitHub Actions executions.

Daylight saving time is handled automatically.

## Configuration

Worker configuration is stored in `wrangler.jsonc`.

Required secret:

- GITHUB_DISPATCH_PAT

The GitHub PAT must have Actions write permission and should be
restricted to the social-scheduler repository.

## Operating Modes

- disabled: No GitHub requests.
- preview: Dispatch dry-run workflows.
- live: Dispatch scheduled publishing workflows.

Live executions also require the appropriate GitHub repository
publishing and scheduling variables.

## Deployment

From the repository root:

```bash
npm run cloudflare:deploy
```

## Observability

Stream Worker logs:

```bash
npm run cloudflare:tail
```

Review GitHub Actions history for actual publication results.

A successful dispatch response does not guarantee that the
corresponding workflow completed successfully.

## Testing

```bash
npm run test:cloudflare
npm test
```

Automated Worker tests use mocked HTTP requests.

## Safety Controls

- Cron invocation freshness limit of two minutes.
- GitHub external dispatch freshness limit of 15 minutes.
- Publishing window validation.
- Existing 60-minute content lateness limit.
- No automatic retry after ambiguous dispatch failures.
- No public HTTP endpoint.
- Separate GitHub authentication credential.
- No social media credentials stored in Cloudflare.

## Limitations

Cloudflare scheduling and GitHub runner availability are
best-effort.

The Worker does not provide a durable dispatch queue or exactly-once
execution guarantees.

Publishing-window definitions must remain synchronized with the
central scheduler configuration.

## Credential Maintenance

Replace GITHUB_DISPATCH_PAT before its expiration.

```bash
npx wrangler secret put GITHUB_DISPATCH_PAT \
  --config cloudflare/scheduler-trigger/wrangler.jsonc
```

Do not commit PAT values to the repository.
