---
impacto: exige_acao
secao: alterado
titulo: Asaas and Efi billing providers were removed (Stripe only)
---

Reseller billing now supports Stripe only. The Asaas and Efi adapters, their connection forms, and the CPF/CNPJ payer-document step in checkout are gone. Database values `asaas` and `efi` stay valid for old rows, but they have no adapter and the code refuses to build one.

## Requer atenção

If you billed customers through Asaas or Efi, those subscriptions are no longer synced or renewed by this app. Move them to Stripe before upgrading, or keep the previous version.
