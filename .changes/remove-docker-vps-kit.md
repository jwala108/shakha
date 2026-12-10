---
impacto: exige_acao
secao: alterado
titulo: The Docker and VPS install kit was removed; the product now deploys to Vercel and Supabase only
---

The Dockerfiles, every `docker-compose*.yml`, the Caddy files, the scheduler container, the HostGator setup kit (`install.sh`, `update.sh`, `backup.sh` and friends), the Ubuntu installers, the shell tests and the image publishing workflow are gone. The app deploys from Git to Vercel, the database lives in Supabase, and scheduled jobs run from `pg_cron`. See `docs/runbooks/vercel-supabase.md`.

## Requer atenção

Existing VPS installs no longer receive updates from this repository. Move the database to a Supabase project, deploy the app to Vercel and run `fn_configurar_agendador` as described in `docs/runbooks/vercel-supabase.md`.
