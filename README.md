# Social Scheduler

[![Social Scheduler Tests](https://github.com/gdbecker/social-scheduler/actions/workflows/tests.yml/badge.svg)](https://github.com/gdbecker/social-scheduler/actions/workflows/tests.yml)

Social Scheduler is a lightweight, configuration-driven social media publishing and analytics system supporting Threads, Bluesky, Mastodon and Instagram.

Developed as part of Garrett's Dev Desk, the project consolidates multi-account content distribution, scheduled publishing, multimedia preparation, publication history, credential maintenance and campaign performance collection into a maintainable Node.js system.

Publishing is orchestrated through Cloudflare Workers and GitHub Actions. Instagram supports single images, educational carousels and Reels through Meta's Unified Login API.

Independent production credential monitoring helps identify authentication failures and upcoming credential expiration.

Read-only analytics can be collected locally and consolidated into unified CSV and JSON reports for campaign evaluation and integration with external analytical systems.

The project prioritizes practical automation, transparent data structures, operational safeguards and minimal infrastructure requirements.

Developed as part of [Garrett's Dev Desk](https://garrettsdevdesk.com).

---

## Why Social Scheduler Exists

Managing content across several social media platforms can introduce unnecessary operational complexity.

Each platform has its own authentication requirements, character limits, media formats, publishing endpoints, and scheduling considerations. Maintaining separate automation systems for each platform can lead to duplicated content, repeated configuration, inconsistent publication histories, and additional maintenance.

Social Scheduler was built to simplify that workflow.

It began as two independent publishing systems for Threads and Bluesky before evolving into a centralized architecture supporting multiple platforms and accounts.

Rather than attempting to eliminate the differences between platforms, Social Scheduler manages those differences through dedicated adapters while sharing the surrounding infrastructure.

## Features

- Centralized JSON-based content queue.
- Multi-platform publishing.
- Multiple publishing accounts.
- Platform-specific content and scheduling overrides.
- Shared repository-based media library.
- Automatic text segmentation for supported platforms.
- Image attachments and accessibility descriptions.
- Connected reply chains on Bluesky and Mastodon.
- Threads image, video, and carousel support.
- Instagram JPEG images, ordered image carousels, and MP4 Reels.
- FFmpeg media preparation and FFprobe validation.
- Cloudflare-triggered publishing, production credential monitoring, and unified four-platform analytics.
- Independent publication history for each destination.
- Configurable publishing windows and lateness limits.
- Offline content validation and dry runs.
- Scheduled and manual GitHub Actions execution.
- Automated Threads access token renewal.
- Queue auditing and legacy content migration utilities.
- Automated regression tests with mocked platform APIs.

## Supported Platforms

| Capability | Threads | Bluesky | Mastodon | Instagram |
| --- | --- | --- | --- | --- |
| Text-only publishing | Yes | Yes | Yes | No |
| Image publishing | Yes | Yes | Yes | JPEG |
| Multiple images | Yes | Yes | Yes | Image carousel |
| Video publishing | Yes | No | No | MP4 Reel |
| Alt text | Yes | Yes | Yes | Images |
| Automatic text splitting | No | Yes | Yes | No |
| Connected replies | No | Yes | Yes | No |
| Platform overrides | Yes | Yes | Yes | Yes |
| Instance-specific limits | N/A | N/A | Yes | N/A |
| Visibility controls | No | No | Yes | No |
| Content warnings | No | No | Yes | No |
| Automated token renewal | Yes | N/A | N/A | No (Unified Login) |
| Independent publication tracking | Yes | Yes | Yes | Yes |
| Read-only analytics | Yes | Yes | Yes | Yes |

This table describes the capabilities implemented by Social Scheduler, not the complete capabilities of each platform's API.

## How It Works

Social Scheduler separates content preparation from platform-specific publication.

```mermaid
flowchart TD
    A[Shared JSON Content Queue] --> B[Central Publishing Engine]
    C[Scheduler Configuration] --> B
    D[Account Configuration] --> B
    E[Shared Media Library] --> B

    B --> F[Threads Adapter]
    B --> G[Bluesky Adapter]
    B --> H[Mastodon Adapter]
    B --> M[Instagram Adapter]

    F --> I[Threads API]
    G --> J[Bluesky API]
    H --> K[Mastodon API]
    M --> N[Instagram API]

    I --> L[Publication History]
    J --> L
    K --> L
    N --> L

    L --> A
```

The central engine discovers queued content, evaluates scheduling eligibility, resolves account configuration, and delegates publication to the appropriate platform adapter.

Each platform maintains its own publication state, allowing one destination to succeed even if another encounters an error.

## Technology Stack

- Node.js 24 or later
- JavaScript ES modules
- GitHub Actions and Cloudflare Workers
- FFmpeg and FFprobe (Instagram media)
- GitHub repository secrets and variables
- JSON configuration and content storage
- Native Fetch API
- Native FormData and Blob APIs
- Node.js built-in test runner
- AT Protocol JavaScript SDK
- Git and GitHub CLI

Social Scheduler does not require a database, a continuously running application server, or a separate frontend.

## Repository Structure

```text
social-scheduler/
├── .github/workflows/    # Publishing, renewal, health monitoring and CI
├── config/              # Scheduler and account settings
├── docs/                # Detailed documentation
├── examples/            # Example content entries
├── media/               # Shared media library
├── posts/               # Content queue and history
├── scripts/
│   ├── analytics/       # Read-only performance collection
│   ├── auth/            # Authentication and health checks
│   ├── instagram/       # Media preparation and validation
│   ├── migration/       # Legacy migration utilities
│   ├── platforms/       # Platform adapters
│   ├── shared/          # Reusable scheduler utilities
│   ├── audit_queue.mjs
│   └── post_due.mjs
├── tests/               # Automated tests
├── .env.example
├── .nvmrc
├── package.json
└── README.md
```

## Getting Started

### Prerequisites

- Node.js 24 or later
- npm
- Git
- Accounts on the social media platforms you intend to use
- Appropriate API credentials
- GitHub CLI for automated Threads secret renewal

FFmpeg and FFprobe are required for Instagram media preparation and local Instagram previews. Threads needs publicly accessible media URLs; the initial Instagram adapter requires commit-pinned media from a public GitHub repository.

### Installation

Clone the repository and install its locked dependencies.

```bash
npm ci
```

If using Node Version Manager:

```bash
nvm use
```

### Local Configuration

Create a local environment file:

```bash
cp -n .env.example .env
chmod 600 .env
```

Populate only the credentials needed for your configured accounts.

Never commit the actual `.env` file or place credentials in content JSON files.

Review:

- `config/accounts.json`
- `config/scheduler.json`
- `.env.example`

Account names and environment variable mappings can be adapted to your own publishing requirements.

Keep publishing disabled while configuring a new installation.

## Example Content

Content is stored as JSON arrays containing one or more entries.

```json
[
  {
    "id": "example-post-001",
    "account": "garretts_dev_desk",
    "theme": "practical_workflows",
    "series": "thoughtful_technology",
    "scheduled_at": "2099-01-05T09:15:00-05:00",
    "posts": [
      "Sometimes the most useful improvement to a workflow is removing a step that never needed to be there."
    ],
    "media": [],
    "alt": [],
    "platforms": {
      "threads": {
        "status": "queued"
      },
      "bluesky": {
        "status": "queued"
      },
      "mastodon": {
        "status": "queued",
        "visibility": "public"
      }
    }
  }
]
```

Each platform must be explicitly included in the `platforms` object.

Platform-specific overrides can be used when content, media, or scheduled publication times differ.

See [Content Format](docs/content-format.md) for more examples.

## Available Commands

| Command | Purpose |
| --- | --- |
| `npm run post:dry-run` | Validate and preview queued content |
| `npm run post:due` | Execute the central scheduler |
| `npm run queue:audit` | Review queue states |
| `npm run tokens:get` | Generate Threads credentials locally |
| `npm run tokens:refresh` | Renew Threads tokens when explicitly enabled |
| `npm run migrate:media` | Preview legacy media migration |
| `npm run migrate:posts` | Preview legacy content migration |
| `npm run check:syntax` | Validate JavaScript syntax |
| `npm test` | Run the complete automated test suite |
| `npm run test:publication-history` | Test Git publication history synchronization without publishing |

Migration and token renewal require explicit opt-in before making changes.

### Targeted Dry Runs

Preview a single platform:

```bash
TARGET_PLATFORM=bluesky npm run post:dry-run
```

Preview a specific account:

```bash
TARGET_ACCOUNT=garretts_dev_desk npm run post:dry-run
```

Preview an individual entry:

```bash
TARGET_POST_ID=example-post-001 npm run post:dry-run
```

Dry runs do not authenticate with social platforms, upload media, publish content, or modify the queue.

## Automated Publishing

GitHub Actions provides four workflows. Cloudflare initiates scheduled publishing dispatches.

| Workflow | Responsibility |
| --- | --- |
| Social Scheduler | Process eligible content and persist publication history |
| Refresh Threads Tokens | Maintain long-lived Threads access tokens |
| Social Scheduler Tests | Run automated regression tests |
| Social Scheduler Credential Health | Verify production credentials daily |

The default publishing windows use the America/New_York timezone.

| Suggested Content Time | Publishing Window |
| --- | --- |
| 9:15 AM | 9:17–10:00 AM |
| 12:00 PM | 12:07–1:00 PM |
| 3:00 PM | 3:02–4:00 PM |
| 6:00 PM | 6:07–7:00 PM |

Scheduled workflow execution is best-effort. Cloudflare dispatches publishing workflows during the configured windows, but GitHub runner availability and API processing can delay execution.

The scheduler applies a maximum lateness threshold and checks publication eligibility to reduce unexpected delayed posting.

## Operational Controls

GitHub repository variables control automated operations.

| Variable | Purpose |
| --- | --- |
| `SOCIAL_PUBLISHING_ENABLED` | Permit live GitHub publishing |
| `SOCIAL_SCHEDULE_ENABLED` | Permit scheduled publishing |
| `THREADS_TOKEN_REFRESH_ENABLED` | Permit real token renewal |
| `INSTAGRAM_PUBLISHING_ENABLED` | Permit Instagram writes |
| `INSTAGRAM_AUTOMATION_ENABLED` | Permit unattended Instagram publishing |
| `SOCIAL_CREDENTIAL_HEALTH_ENABLED` | Permit scheduled credential verification |

New installations should initially set these variables to `false`.

Platform-level and account-level settings provide additional publication controls.

## Reliability and Safety

Social Scheduler is designed to handle publication failures conservatively.

Publication states include:

- `queued`
- `publishing`
- `posted`
- `missed`
- `error`
- `partial`
- `uncertain`

An ambiguous publication attempt requires manual verification before retrying.

The scheduler records publication progress locally, commits queue updates to GitHub, and attempts to preserve recovery artifacts when publication history cannot be pushed. Since v1.2.1, ambiguous Git push failures are checked against remote main, with bounded retries and HTTP/1.1 fallback when needed. Only Git synchronization is retried; an already-published social post is not sent again by the retry logic. Unresolved persistence failures still require a manual pause and reconciliation; see [Operations](docs/operations.md#13-failed-publication-history-persistence).

These safeguards reduce duplicate-publication risks but do not provide an exactly-once delivery guarantee.

## Social Media Analytics

Social Scheduler includes a read-only analytics component
for Threads, Bluesky, Mastodon, and Instagram.

The analytics subsystem connects existing publication
history with available platform engagement metrics.

Exports include:

- Content identifiers and campaign metadata.
- Actual publication text where available.
- Publication timestamps and URLs.
- Scheduling delay and post age.
- Content characteristics.
- Likes, replies, reposts, and other supported metrics.
- Calculated platform-specific core interaction totals.
- Instagram media format, reach, comments, saves, and optional Reel watch time.
- View-based engagement rates where available, and Instagram reach-based rates.
- Collection status and data quality summaries.

### Export Analytics

Synchronize publication history:

```bash
git pull --ff-only
```

Export the last 21 calendar dates:

```bash
npm run analytics:export -- --days=21
```

Export a particular account and campaign:

```bash
npm run analytics:export -- \
  --days=21 \
  --account=garretts_dev_desk \
  --series=example_campaign
```

Preview eligible publications:

```bash
npm run analytics:export -- --days=21 --preview
```

Export without contacting platform APIs:

```bash
npm run analytics:export -- --days=21 --offline
```

Generated CSV and JSON files are stored locally and
excluded from Git.

### Analytics Documentation

- [Analytics guide](docs/analytics.md)
- [Campaign analysis prompts](docs/analytics-prompts.md)
- [Account setup](docs/account-setup.md)

The analytics subsystem does not publish content or
modify existing publication history.

## Security and Privacy

- Credentials are stored in local environment variables or GitHub Secrets.
- Access tokens are not included in content entries.
- API errors are sanitized before logging.
- Platform credentials are isolated by account.
- Token renewal uses a repository-restricted GitHub PAT.
- Automated tests use simulated or mocked platform interactions.

Content queues, media, publication histories, workflow logs, and certain artifacts may be publicly accessible when the repository is public.

Do not store private content, confidential information, or credential-bearing media URLs in a public repository.

Social Scheduler is not a private content storage service.

## Testing

Run all automated tests:

```bash
npm test
```

Run platform-specific tests:

```bash
npm run test:bluesky
npm run test:threads
npm run test:threads-auth
npm run test:mastodon
npm run test:instagram-all
npm run test:analytics-all
npm run test:production-credentials
npm run test:publication-history
```

The test suite covers shared utilities, scheduling eligibility, account routing, publication states, platform request preparation, authentication behavior, media handling, and failure recovery.

The production API integrations have also been exercised through controlled live publication tests.

## Documentation

- [Architecture](docs/architecture.md)
- [Content Format](docs/content-format.md)
- [Account Setup](docs/account-setup.md)
- [Operations Guide](docs/operations.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Legacy Migration](docs/migration.md)
- [Credential Maintenance](docs/credential-maintenance.md)
- [Instagram Content Preparation](docs/instagram-content.md)
- [Instagram Publishing](docs/instagram-publishing.md)
- [Instagram Analytics](docs/instagram-analytics.md)
- [Social Intelligence Handoff](docs/instagram-analytics-migration.md)

## Project Scope

Social Scheduler is intended for personal publishing workflows, small projects, and developers who prefer transparent, configurable automation.

It is not intended to replace enterprise social media management platforms.

It currently does not provide:

- A hosted scheduling dashboard.
- Social media analytics.
- Team approval workflows.
- Guaranteed publication times.
- Automatic reconciliation of every ambiguous publication.
- Support for every platform-specific content type.

Use the scheduler responsibly and follow each platform's API requirements, automation policies, and community standards.

Social Scheduler includes an independent production
credential health workflow that periodically verifies
enabled publishing credentials and records sanitized
health and expiration reports in GitHub Actions.

The monitoring workflow does not publish content,
modify publication history, or automatically replace
credentials.

## About Garrett's Dev Desk

Garrett's Dev Desk is a collection of practical software experiments and thoughtful digital tools designed to simplify everyday workflows.

Social Scheduler reflects that philosophy by consolidating repeated work into a smaller, more maintainable system.

Learn more at [garrettsdevdesk.com](https://garrettsdevdesk.com).

## License

The Social Scheduler software is licensed under the MIT License.
See [LICENSE](LICENSE) for details.

Original Garrett's Dev Desk and Edge Studio content, branding,
graphics, and product-related materials stored under `posts/`
and `media/` are excluded from the software license unless
explicitly stated otherwise.

Third-party materials remain subject to their respective licenses.