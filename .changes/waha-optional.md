---
impacto: capacidade_nova
secao: alterado
titulo: WAHA settings are optional, and the health check ignores WAHA when it is not configured
---

`WAHA_API_BASE_URL`, `WAHA_API_KEY`, `WAHA_WEBHOOK_BASE_URL` and `WAHA_BYO_ENCRYPTION_KEY` no longer have to be set in production. An install that uses only the Meta WhatsApp Cloud API reports healthy without a WAHA entry in `/api/v1/health`. The WAHA code itself is still in the repository.
