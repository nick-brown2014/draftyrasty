# Drafty Rasty

A React site for a fantasy football league. The home page pins the full newest recap, and the blog, constitution, historical standings, and offseason proposals each have their own page. The repository includes sample league content.

## Run locally

Use Node.js 22 (22.12 or later). The Vite development server also serves the API functions. To test data changes, use an isolated Redis instance, not the production database. With Docker:

```sh
docker network create draftyrasty-dev
docker run -d --name draftyrasty-redis --network draftyrasty-dev redis:7-alpine
docker run -d --name draftyrasty-redis-http --network draftyrasty-dev \
  -p 127.0.0.1:8079:80 -e SRH_MODE=env -e SRH_TOKEN=draftyrasty-local-only \
  -e SRH_CONNECTION_STRING=redis://draftyrasty-redis:6379 hiett/serverless-redis-http:latest
```

Copy `.env.example` to `.env.local`. For this Docker setup, set `KV_REST_API_URL=http://127.0.0.1:8079`, `KV_REST_API_TOKEN=draftyrasty-local-only`, and a local `ADMIN_PASSWORD`. Leave Resend unset unless you want real email notifications.

```sh
npm ci
npm run seed
npm run dev
npm run lint
npm run typecheck
npm test
npm run build
```

## Update league content

- **Blog posts:** Create, edit, and delete posts in `/admin` under Blog posts; they are stored in Redis and served publicly at `/api/posts`. Posts sort by date, newest first. The Markdown files under `src/content/posts/` (frontmatter `title`, `date` as `YYYY-MM-DD`, `author`, then the Markdown body) are only the initial seed for `npm run seed`; editing them does not update live posts.
- **Constitution:** Sign into `/admin`, edit the Markdown, enter a change note, and publish a new version. Use headings for the automatic table of contents.
- **Standings:** In `/admin`, use **Import from ESPN** to pull completed seasons from ESPN Fantasy Football (enter a League ID plus `SWID`/`espn_s2` cookies for private leagues, or leave blank to use server env vars), or edit the JSON array directly. Each season has a numeric `season` and a `teams` array (`team`, `owner`, `wins`, `losses`, `ties`, `pf`, `pa`, `finish`). Enter a change note and publish. You can also run `ESPN_LEAGUE_ID=<id> [ESPN_SWID=...] [ESPN_S2=...] npm run import:espn` (add `-- --publish` to also publish directly to Redis).
- **Proposals:** Submissions are stored in Redis and appear on the proposals page immediately, without the submitter's name. Voting happens offline at the start of each league year. The commissioner can delete proposals from `/admin`.

Public Constitution and Standings pages always show the latest version. Browse older versions in `/admin` under each section's **Version history**; **Load into editor** copies a version into the editor so you can republish it.

## Deploy to Vercel

Import the repository as a Vite project and use Node.js 22.x. `vercel.json` sends browser routes to the React app without intercepting the API functions.

Connect an Upstash Redis database and configure these server-side environment variables in Vercel:

| Variable | Purpose |
| --- | --- |
| `KV_REST_API_URL` and `KV_REST_API_TOKEN` | Upstash REST endpoint and read/write token. The app also accepts `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` or `PROD_KV_REST_API_URL`/`PROD_KV_REST_API_TOKEN` (the Vercel Upstash integration with a `PROD` prefix) as fallbacks. |
| `ADMIN_PASSWORD` | Strong, unique commissioner password (use ASCII characters). The browser keeps it in memory for the current admin visit and sends it in the Authorization header over HTTPS. |
| `RESEND_API_KEY`, `PROPOSALS_TO_EMAIL`, and `PROPOSALS_FROM_EMAIL` | Optional. Set all three to email the commissioner after a proposal is saved. The sender must use a domain verified in Resend. |
| `ESPN_LEAGUE_ID`, `ESPN_SWID`, and `ESPN_S2` | Optional. Default ESPN league ID and private-league cookies used when triggering **Import from ESPN** in `/admin` (or running `npm run import:espn`) without entering them each time. |

Keep production and preview Redis databases separate. Never prefix credentials with `VITE_` or commit them.

To initialize a new Redis database, run `npm run seed` from a trusted shell configured with that database's REST settings. This imports `src/content/constitution.md` and `src/data/standings.json` as version 1 if there are no versions yet, along with the proposals from `src/data/proposals.json` and the blog posts from `src/content/posts/`. The seed command is safe to run again: it does not overwrite versions or restore deleted proposals. These files are seed inputs only; editing them does not update live data.

Submissions are limited to five requests per IP per ten-minute window. Admin API requests are limited to 20 per IP per minute. The browser never receives the Redis token.
