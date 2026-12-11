---
impacto: exige_acao
secao: alterado
titulo: WAHA (WhatsApp by QR code) was removed; WhatsApp now connects through the Meta Cloud API only
---

The WAHA client, its webhook routes, the QR connect and pairing flows, the chat-history import and its cron, and the proxy and device-contact tools are gone. Channels already stored with provider `waha` stay in the database but can no longer send or receive. Connect the number through the Meta Cloud API instead.

## Requer atenção

Any number paired by QR code stops working. Reconnect it through the Meta Cloud API in Connections.
