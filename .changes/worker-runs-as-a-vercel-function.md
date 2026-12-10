---
impacto: capacidade_nova
secao: adicionado
titulo: The agent worker can run as a short Vercel function (worker-tick)
---

New route `GET /api/v1/cron/worker-tick` runs the same engine as the 24/7 worker (turns, follow-ups, `event_log` drain, reaper) for a bounded window and then returns. It exits on its own as soon as there is nothing to do, so an idle tick costs a few seconds. Incoming customer messages also wake it right away (`acordarWorker`), so the first reply does not wait for the next scheduled minute.

The Docker worker and scheduler keep working unchanged; the route is safe to run next to them because jobs are claimed with `FOR UPDATE SKIP LOCKED`.
