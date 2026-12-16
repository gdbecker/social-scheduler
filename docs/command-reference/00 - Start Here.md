# Social Scheduler — Master command reference

**Version baseline:** v1.2.0 • December 15, 2026 • macOS / Node.js 24 • Garrett’s Dev Desk

Personal reference for the four-platform scheduler. Open this folder in Obsidian or any Markdown editor. The individual notes are also combined into a single master Markdown file outside the ZIP.

## Index

- [01 — Quick reference](01%20-%20Quick%20Reference.md)
- [02 — Terminal and setup](02%20-%20Terminal%20and%20Setup.md)
- [03 — Queue and publishing](03%20-%20Queue%20and%20Publishing.md)
- [04 — Analytics](04%20-%20Analytics.md)
- [05 — Instagram media](05%20-%20Instagram%20Media.md)
- [06 — Credentials](06%20-%20Credentials.md)
- [07 — GitHub Actions and controls](07%20-%20GitHub%20Actions%20and%20Controls.md)
- [08 — Cloudflare](08%20-%20Cloudflare.md)
- [09 — Tests and troubleshooting](09%20-%20Tests%20and%20Troubleshooting.md)
- [10 — Git everyday](10%20-%20Git%20Everyday.md)
- [11 — Tags and releases](11%20-%20Tags%20and%20Releases.md)
- [12 — Migration and backups](12%20-%20Migration%20and%20Backups.md)
- [13 — Recovery runbooks](13%20-%20Recovery%20Runbooks.md)
- [14 — Complete npm inventory](14%20-%20Complete%20npm%20Inventory.md)
- [15 — Environment and configuration](15%20-%20Environment%20and%20Configuration.md)

## Safety and conventions

Commands are intended for the repository root unless stated otherwise. Replace sample IDs, dates, paths and account names before running. Run commands individually when checking results. `--` separates npm arguments from script arguments; scheduler publishing uses environment variables, not analytics-style flags. GitHub `-f` fields are workflow inputs, not npm flags.

- **Read-only:** inspections, previews, status and tests (tests may create temporary fixtures).
- **Local write:** media preparation, offline exports, editing, staging, commits, migration apply.
- **Remote action:** live publish, token renewal, push, workflow dispatch, secrets, variables, deployments. Read the surrounding instructions first.

Never put actual tokens in this notebook, shell command history, screenshots, or Git. Public GitHub media and workflow logs are public. A successful workflow dispatch does not guarantee publication. Never blindly retry uncertain writes.

## Basis and limitations

Built from the supplied `social-scheduler.zip` source archive, overlaid with `social-scheduler-v1.2.0-release-corrections.zip` (the final replacement package), plus the established release workflow. Exact script inventory comes from the resulting package.json. CLI arguments and defaults were checked against script parsers; workflow inputs and schedules against YAML. General Git/macOS commands are supplemental reference material. The live tagged checkout was not retrieved; your later local edits may differ. No commands were executed against your production accounts. The archive is a reference, not a replacement for source code.

Notable differences from earlier conversation: the supplied workflow defaults `allow_late_posts` to **true**; always specify false for ordinary runs. The supplied scheduler config has 1500 minutes of lateness, while the final .env.example uses 60; check your actual policy. Threads renewal YAML specifies an Eastern timezone; health monitoring uses fixed UTC. Instagram Unified Login uses existing-token mode, not legacy OAuth. Analytics remain in this repo as a working fallback while Social Intelligence evolves.
