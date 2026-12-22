# Drafty Rasty

A React site for a fantasy football league. The home page pins the full newest recap, and the blog, constitution, historical standings, and offseason proposals each have their own page. The repository includes sample league content.

## Run locally

Use Node.js 22 (22.12 or later).

```sh
npm ci
npm run dev
npm run lint
npm run typecheck
npm test
npm run build
```

The Vite dev server serves the website only. To exercise actual form delivery locally, set the variables below and use the Vercel CLI's `vercel dev` instead. Tests stub the email provider and do not send email.

## Update league content

- **Recaps:** Add a Markdown file under `src/content/posts/`. The file name without `.md` is the slug in the post URL; use a stable lowercase, hyphenated name. Include this frontmatter:

  ```yaml
  ---
  title: The championship recap
  date: 2025-12-30
  author: Commissioner
  ---
  ```

  Put the post below the frontmatter. Posts sort by date, newest first.
- **Constitution:** Edit `src/content/constitution.md`. Start sections with Markdown headings; they populate the table of contents automatically.
- **Standings:** Add a season to `src/data/standings.json` with each team's owner, regular-season wins, losses, ties, points for (`pf`), points against (`pa`), and final `finish`. A finish of `1` marks the champion.
- **Proposals:** Review emails, then add approved submissions to `src/data/proposals.json` with a unique ID, season, title, description, rationale, status (`pending vote`, `passed`, or `failed`), and vote counts (`yes`, `no`, and `abstain`). Managers vote outside the site; the commissioner publishes the results by editing this file. Form submissions do not publish or accept votes automatically.

Commit and redeploy to publish content updates.

## Deploy to Vercel

Import the repository as a Vite project and use Node.js 22.x. `vercel.json` sends browser routes to the React app without intercepting `/api/proposals`.

In Vercel's project settings, add the following server-side environment variables for each environment where the form should send real email:

| Variable | Purpose |
| --- | --- |
| `RESEND_API_KEY` | Resend API key with permission to send email. |
| `PROPOSALS_TO_EMAIL` | Commissioner's address. |
| `PROPOSALS_FROM_EMAIL` | Sender address on a domain verified in Resend. |

For local use, copy `.env.example` to `.env.local` and supply your own values. Keep the API key server-side; never prefix it with `VITE_` or commit it.

The form endpoint is public and accepts submissions without manager sign-in. If this site becomes a target for spam, apply rate limiting to `POST /api/proposals` at the hosting layer.
