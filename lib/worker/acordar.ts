/**
 * Acorda o worker: pede à rota `/api/v1/cron/worker-tick` uma janela agora.
 *
 * O worker de turnos (`workers/agent-worker/main.ts`) é um processo 24/7 no self-host
 * em Docker. Em Vercel + Supabase ele vira uma janela curta por chamada
 * (`rodarJanelaDoWorker`), disparada de duas maneiras:
 *
 *   1. todo minuto, pelo `pg_cron` do Supabase (`fn_configurar_agendador`, migration
 *      9682) — a rede de segurança, que garante que nada espera mais que um minuto;
 *   2. por este chute, quando chega mensagem de cliente — o que deixa a primeira
 *      resposta sair em segundos em vez de esperar o próximo minuto.
 *
 * Chute é otimização, nunca garantia: falha é engolida (o pg_cron cobre) e nunca
 * atrasa nem derruba o webhook que o chamou.
 */
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

/** No máximo um chute por instância a cada tanto: uma rajada de mensagens vira uma janela. */
const INTERVALO_MINIMO_MS = 10_000;
let ultimoChute = 0;

/** Endereço público da própria instalação, onde a rota worker-tick responde. */
function enderecoDaInstalacao(): string | null {
  const configurado = env.NEXT_PUBLIC_APP_URL?.trim();
  if (configurado) return configurado.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  return vercel ? `https://${vercel}` : null;
}

export async function acordarWorker(agora: number = Date.now()): Promise<void> {
  // Só onde o worker NÃO é um processo à parte. No Docker o laço já está de pé.
  if (process.env.VERCEL !== "1" && process.env.DESKCOMM_WORKER_SERVERLESS !== "1") return;
  if (agora - ultimoChute < INTERVALO_MINIMO_MS) return;
  const base = enderecoDaInstalacao();
  const segredo = env.INTERNAL_CRON_SECRET || env.INTERNAL_SECRET;
  if (!base || !segredo) return;
  ultimoChute = agora;
  try {
    // A rota responde na hora e trabalha depois da resposta: não esperamos o trabalho.
    await fetch(`${base}/api/v1/cron/worker-tick`, {
      method: "GET",
      headers: { authorization: `Bearer ${segredo}` },
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
  } catch (err) {
    logger.warn("[worker.acordar] chute falhou; o pg_cron cobre no próximo minuto", {
      detail: err instanceof Error ? err.message.slice(0, 120) : "desconhecido",
    });
  }
}

/** Só para teste. */
export function __reiniciarChuteParaTeste(): void {
  ultimoChute = 0;
}
