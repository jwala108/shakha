---
impacto: exige_acao
secao: alterado
titulo: CEP autofill and CNPJ lookup/enrichment (BrasilAPI) were removed
---

Address fields are now plain text. The company "Consultar CNPJ" and "Enriquecer CNPJ" buttons, `GET /api/v1/companies/lookup`, `POST /api/v1/companies/{id}/enrich` and `GET /api/v1/contacts/cep` are gone. Company imports no longer trigger enrichment. The `enrich` and `enrichCompanies` request fields are accepted and ignored.

## Requer atenção

Integrations that called the removed endpoints get 404. Nothing needs to change in the database.
