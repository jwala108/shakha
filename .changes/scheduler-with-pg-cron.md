---
impacto: capacidade_nova
secao: adicionado
titulo: Cron routes can be scheduled by Supabase pg_cron (free-tier profile)
---

`fn_configurar_agendador(url, secret, 'gratis' | 'completo')` schedules every cron route through `pg_cron` + `pg_net`, so Vercel Hobby (daily crons only) is enough. Setup steps: `docs/runbooks/vercel-supabase.md`. The Docker scheduler keeps working unchanged.
