# DeskcommCRM

An open source sales operating system with native AI agents. WhatsApp is the primary channel.
Agents answer, qualify and move the funnel together with humans, and the whole CRM is exposed
over MCP.

This copy of the project runs on **Vercel + Supabase only**. There is no Docker, no VPS, no
Redis, and no separate worker or scheduler container.

| Piece | Where it runs |
| --- | --- |
| App, API, agent worker window | Vercel (Next.js 16) |
| Database, auth, storage, realtime | Supabase |
| Scheduled jobs | Supabase `pg_cron` + `pg_net` calling `/api/v1/cron/*` |
| Rate limits and debounce | Postgres (`rate_limit_counters`) |
| AI | Vercel AI Gateway |

## Get it running

Follow **[docs/runbooks/vercel-supabase.md](docs/runbooks/vercel-supabase.md)**. In short:

1. Create a Supabase project and apply `supabase/baseline.sql`.
2. Import this repository into Vercel and set the environment variables listed in `.env.example`.
3. Run `select public.fn_configurar_agendador('https://your-app.vercel.app', '<cron secret>', 'gratis')`
   in the Supabase SQL editor to switch on the scheduled jobs.

The runbook also lists the free-tier limits (Supabase pauses idle projects after 7 days,
Vercel Hobby crons run once a day, functions are capped at 300 s and request bodies at 4.5 MB).

## Develop locally

```bash
nvm use            # node 22
pnpm install
cp .env.example .env.local   # fill in
pnpm dev           # http://localhost:3000
pnpm typecheck && pnpm lint && pnpm test:unit
```

Schema: apply `supabase/baseline.sql` (not the migration chain). `pnpm test:db` needs a
Postgres it can start and is the gate for schema and RLS changes.

## Where to read next

| Doc | What it covers |
| --- | --- |
| [`CLAUDE.md`](CLAUDE.md) / [`AGENTS.md`](AGENTS.md) | Conventions and rules for contributors and coding agents |
| [`VISION.md`](VISION.md), [`ARCHITECTURE.md`](ARCHITECTURE.md) | Product vision and architecture |
| [`docs/index.md`](docs/index.md) | Index of all docs. Some older docs are still in Portuguese and may describe the removed VPS kit |
| [`docs/current-state.md`](docs/current-state.md) | What is done, incomplete and broken |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | How to contribute |

License: MIT.
