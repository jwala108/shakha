---
impacto: nada_mudou
secao: corrigido
titulo: Vercel functions now run in Singapore, next to the database
---

Vercel ran every server function in its default US region (`iad1`) while the Supabase database is in Singapore, so each of the 10 to 20 database calls behind a page crossed the ocean (about 200 ms each). `vercel.json` now pins functions to `sin1`, which makes pages load several times faster. If your Supabase project is in another region, change `regions` in `vercel.json` to the nearest Vercel region.
