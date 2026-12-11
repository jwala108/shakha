# Run on Vercel (Hobby) + Supabase (Free)

This app needs only two platforms: Vercel for the web app and the worker, Supabase for Postgres, Auth, Storage and Realtime. Nothing here has been run against a live project yet; follow the steps in order and check each one.

## 1. Supabase

1. Create a project (pick the region closest to your users).
2. Apply `supabase/baseline.sql` once in the SQL editor (or with `psql`).
3. Collect: project URL, anon key, service-role key, and the **session pooler** connection string (port 5432).

## 2. Vercel

1. Import the GitHub repo. Framework is detected from `vercel.json`.
2. Functions run in `sin1` (Singapore), set by `"regions"` in `vercel.json`, because the Supabase project is in Singapore. If your Supabase project is in another region, change that value to the nearest Vercel region; the Vercel default `iad1` (US) adds about 200 ms to every database call from Asia.
3. Add environment variables:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | from Supabase |
| `SUPABASE_DB_URL` | session pooler string, port 5432 |
| `DB_POOL_MAX` | `2` or `3` |
| `INTERNAL_SECRET` | random 32+ chars |
| `INTERNAL_CRON_SECRET` and `CRON_SECRET` | the **same** random value |
| `AI_CRED_AES_KEY`, `CPF_ENCRYPTION_KEY` | random keys (required by `lib/env.ts` in production). WAHA_* are no longer needed |
| `WAHA_WEBHOOK_BASE_URL` | your app URL (still required by `lib/env.ts` in production) |
| `NEXT_PUBLIC_APP_URL` | your production URL |
| `SENTRY_DSN` | optional |

Redis/Upstash is **not** needed; rate limits and debounce use Postgres.

## 3. Turn on the scheduler (one time)

Vercel Hobby crons run at most once a day, so the minute-level jobs are driven by Supabase `pg_cron` + `pg_net`. In the SQL editor run:

```sql
select public.fn_configurar_agendador('https://YOUR-APP.vercel.app', '<same value as INTERNAL_CRON_SECRET>', 'gratis');
select public.fn_estado_do_agendador();
```

`gratis` schedules 7 routes every minute (including `worker-tick`) and slows the rest to every 5 or 15 minutes, about 480k invocations a month. Use `'completo'` on a paid plan. To stop: `select public.fn_desligar_agendador();`.

The daily Vercel cron in `vercel.json` is only a heartbeat.

## 4. Free-tier limits to know

- **Supabase Free pauses after 7 days of low activity.** Restore from the dashboard. Do not assume `pg_cron` counts as activity.
- **Vercel Hobby:** crons once a day; functions max 300 s, 2 GB, 250 MB bundle; request body 4.5 MB (uploads above that fail, while WhatsApp media can be up to 50 MB); 1M invocations, 4 CPU-hours and 360 GB-hours a month. Hobby is intended for personal, non-commercial use; check Vercel's terms before taking customers.
- No `ffmpeg` on Vercel: voice-note and video conversion are not available until `ffmpeg-static` is wired in.
- Advisory locks (prospecting) need the **session** pooler, not the transaction pooler.
- Meta CAPI is unchanged, but is untested against a real Cloud API number (attribution reads `referral.ctwa_clid`).
