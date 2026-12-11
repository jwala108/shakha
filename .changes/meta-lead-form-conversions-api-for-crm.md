---
impacto: capacidade_nova
secao: corrigido
titulo: Meta lead form leads now send conversion events to Meta
---

Leads from Meta Instant Forms (Lead Ads) never sent any stage or purchase event to Meta: the CRM saved Meta's lead ID but the sender only looked for a Click-to-WhatsApp click ID or website cookies. These leads now send events in Meta's "Conversions API for CRM" format: `user_data.lead_id`, `action_source: system_generated`, `custom_data.event_source: crm` and `lead_event_source`, plus the hashed phone and email. Click-to-WhatsApp leads are unchanged. The ads side of the Meta API (conversions, insights, campaigns) also moves from the retired Marketing API v22.0 to v25.0; WhatsApp messaging stays on v22.0, which Meta supports until May 2027.
