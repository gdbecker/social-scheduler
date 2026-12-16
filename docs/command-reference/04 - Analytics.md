# Analytics — all four platforms

Read-only toward publication history and social content. Live mode authenticates and writes local reports. Pull latest history first.
```bash
git pull --ff-only
npm run analytics:export -- --help
npm run analytics:export -- --days=21 --account=garretts_dev_desk --platform=all
```
| Flag | Values / behavior |
|---|---|
| --days=N | Rolling inclusive publication-date window, default 21; positive integer up to 3660 |
| --from=YYYY-MM-DD | Start inclusive; pair with --to, not --days |
| --to=YYYY-MM-DD | End inclusive |
| --platform=VALUE | all (default), threads, bluesky, mastodon, instagram |
| --account=VALUE | all (default), garretts_dev_desk, edge_studio |
| --theme=VALUE | exact normalized theme filter |
| --series=VALUE | exact normalized campaign series filter |
| --preview | No API calls or output files |
| --offline | Metadata-only CSV/JSON; no API requests |
| --quiet | Suppress intermediate progress |
| --help | Usage |

## Examples
```bash
npm run analytics:export -- --days=7
npm run analytics:export -- --days=14 --platform=threads
npm run analytics:export -- --days=21 --platform=bluesky
npm run analytics:export -- --days=30 --platform=mastodon
npm run analytics:export -- --days=21 --platform=instagram
npm run analytics:export -- --from=2027-01-04 --to=2027-01-24 --account=garretts_dev_desk
npm run analytics:export -- --days=21 --series=home_systems_record --account=garretts_dev_desk
npm run analytics:export -- --days=30 --theme=home_organization --platform=instagram
npm run analytics:export -- --days=7 --platform=all --preview
npm run analytics:export -- --days=7 --platform=all --offline
npm run analytics:export -- --days=21 --quiet
open analytics/exports
open analytics/snapshots
```
Filters combine with AND. Date selection uses actual publication dates in Eastern time, not engagement event dates. Each snapshot is cumulative at collection time. Do not sum successive snapshots as independent activity. CSV blanks/JSON null mean unavailable, not zero. One carousel = one row; multi-segment threads can have multiple rows. Four-platform report does not imply every platform has a post in range. Instagram interaction total = likes + comments + shares + saves; others = likes/favorites + replies + reposts/boosts. Compare within platform and similar post ages. Watch-time units/availability need verification; historical missing IDs cannot be recovered from this exporter alone.

## Individual Instagram media diagnostic
```bash
npm run instagram:inspect -- --help
npm run instagram:inspect -- --media-id=YOUR_PUBLISHED_MEDIA_ID --format=image
npm run instagram:inspect -- --media-id=YOUR_PUBLISHED_MEDIA_ID --format=carousel
npm run instagram:inspect -- --media-id=YOUR_PUBLISHED_MEDIA_ID --format=reel
npm run instagram:inspect -- --account=garretts_dev_desk --media-id=YOUR_PUBLISHED_MEDIA_ID
```
Flags: `--media-id` required numeric string, `--account` GDD default or edge_studio, `--format` optional known image/carousel/reel, `--help`. Use `published_posts[].id`, not creation ID. Diagnostics may return nonzero for partial results.

## List Instagram publication IDs
```bash
node --input-type=module <<'JS'
import { loadConfig } from './scripts/shared/config.mjs';
import { loadQueue } from './scripts/shared/storage.mjs';
const q = loadQueue(loadConfig());
if (q.errors.length) throw Error('Queue loading failed');
console.table(q.documents.flatMap(d => d.items.flatMap(p =>
  (p.platforms?.instagram?.published_posts ?? []).map(r => ({
    content_id: p.id, account: p.account, format: p.platforms.instagram.format,
    media_id: r.id, published_at: r.posted_at
  }))));
JS
```
## Check newest consolidated live snapshot
```bash
node --input-type=module <<'JS'
import fs from 'node:fs';
import { CSV_COLUMNS } from './scripts/analytics/metrics.mjs';
const dir = 'analytics/snapshots';
const candidates = fs.readdirSync(dir).filter(n => n.endsWith('.json'))
  .map(n => ({name:n, data:JSON.parse(fs.readFileSync(`${dir}/${n}`, 'utf8'))}))
  .filter(x => x.data.collection_mode === 'live' && x.data.filters?.platform === 'all' && x.data.filters?.account === 'garretts_dev_desk')
  .sort((a,b) => Date.parse(b.data.collected_at)-Date.parse(a.data.collected_at));
if (!candidates.length) throw Error('No matching live snapshot');
const {name,data} = candidates[0];
console.log(name, data.collected_at, 'rows:', data.rows.length);
console.table(['threads','bluesky','mastodon','instagram'].map(platform => {
  const rows = data.rows.filter(r => r.platform === platform);
  return {platform, rows:rows.length, success:rows.filter(r=>r.collection_status==='success').length,
    partial:rows.filter(r=>r.collection_status==='partial').length,
    unavailable:rows.filter(r=>r.collection_status==='unavailable').length,
    error:rows.filter(r=>r.collection_status==='error').length};
}));
const expected = [...CSV_COLUMNS].sort().join('|');
const invalid = data.rows.filter(r=>Object.keys(r).sort().join('|')!==expected);
console.log('Columns:', CSV_COLUMNS.length, 'Invalid rows:', invalid.length);
if (invalid.length) process.exitCode=1;
JS
```
Expected v1.2.0 schema: 52 columns. Verify report freshness, filters and statuses; zero invalid schema rows alone is not proof of API success.
