---
impacto: capacidade_nova
secao: adicionado
titulo: Rate limits and the debounce run on Postgres, so Redis is optional
---

The rate limits (login, webhooks, AI dispatch, API) and the knowledge-base indexing debounce now use Postgres when no Redis is configured. Migration 9681 adds the `rate_limit_counters` table and the `fn_limite_*` functions, callable only by the server.

`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are now optional in production. If they are set, Redis is used exactly as before; if not, Postgres is the store, and the in-memory counter stays only as a last resort when the database does not answer. The health check no longer reports a missing Redis as degraded.
