---
impacto: exige_acao
secao: alterado
titulo: Voice calling (WaCalls, SIP trunk, voice agent, Calls screen) was removed
---

The WhatsApp call bridge, the SIP trunk settings, the voice agent worker, the Calls screen and its API routes are gone. Cold Call keeps working through the phone's own dialer (`tel:` link). Existing `voice_calls` and `voip_trunk_settings` tables are left in place and untouched; nothing is dropped.

## Requer atenção

If you used WhatsApp or SIP calls, they stop working. Remove the `wacalls`/`asterisk` services and the `WACALLS_*` and `VOIP_*` variables from your deployment; nothing else needs to change.
