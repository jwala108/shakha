/**
 * Replay of the QR-channel (WAHA) webhook archive. WAHA was removed, so there is
 * nothing to replay here; the module stays only because the `webhook-replay` cron
 * and `reprocessar-entradas-aceitas.ts` share its result type and attempt cap.
 */
import type { createAdminClient } from "@/lib/supabase/admin";

/** With the cron every minute, ~20 min of database outage before giving up. */
export const MAX_TENTATIVAS = 20;

type Admin = ReturnType<typeof createAdminClient>;

export interface ResultadoDoReplay {
  lidas: number;
  processadas: number;
  ainda_falhando: number;
  desistidas: number;
}

export async function reprocessarArquivoDeWebhooks(
  _admin: Admin,
  _now: Date,
  _requestId: string,
): Promise<ResultadoDoReplay> {
  return { lidas: 0, processadas: 0, ainda_falhando: 0, desistidas: 0 };
}
