/**
 * GET/POST /api/v1/cron/worker-tick — uma janela do worker de turnos, para Vercel.
 *
 * ─── Por que existe ─────────────────────────────────────────────────────────
 *
 * Quem responde o cliente (turno do agente, follow-up, drain do `event_log`, reaper)
 * é o `workers/agent-worker`, um processo 24/7. Vercel não tem processo 24/7. Esta
 * rota roda o MESMO motor por uma janela limitada e devolve o controle: ver
 * `JanelaDoWorker` e `rodarJanelaDoWorker`. A fila já era durável em Postgres
 * (`job_queue`: posse com prazo, tentativas, recuo, `dead` + aviso), então nada se
 * perde entre uma janela e outra — o que uma janela deixa, a próxima pega.
 *
 * ─── Quem chama ─────────────────────────────────────────────────────────────
 *
 *   - `pg_cron` + `pg_net` do Supabase, todo minuto (`fn_configurar_agendador`);
 *   - `acordarWorker()` (`lib/worker/acordar.ts`), quando chega mensagem de cliente;
 *   - o Vercel Cron, se houver (plano Pro: 1×/min; Hobby só aceita 1×/dia).
 *
 * ─── Responde na hora ───────────────────────────────────────────────────
 *
 * O trabalho roda em `after()`, depois da resposta, dentro do `maxDuration` da função.
 * Quem chamou (o `pg_net` tem prazo curto) não precisa esperar — e, se desistir da
 * conexão, o trabalho continua.
 *
 * ─── Limites do plano gratuito (Vercel Hobby) ───────────────────────────────
 *
 * Função: no máximo 300 s. A janela pega trabalho por até CLAIM_MS e espera os jobs em
 * voo por até GRACE_MS: 200 s + 70 s = 270 s, folga de 30 s. A janela sai sozinha
 * quando não há nada a fazer (~6 a 10 s), então a conta de CPU e memória do plano
 * (4 h de CPU ativa, 360 GB-h/mês) só cresce com o trabalho real.
 */
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import type { NextRequest } from "next/server";

import { autorizaCron } from "@/lib/auth/cron-auth";
import { fail, ok } from "@/lib/api/wrappers";
import { logger } from "@/lib/logger";
import { rodarJanelaDoWorker } from "@/workers/agent-worker/main";

export const dynamic = "force-dynamic";
// Hobby: 300 s é o teto. Plano pago pode subir (até 800 s) editando este número.
export const maxDuration = 300;

const CLAIM_MS = 200_000;
const GRACE_MS = 70_000;

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();

  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }

  after(async () => {
    try {
      const r = await rodarJanelaDoWorker({ claimMs: CLAIM_MS, graceMs: GRACE_MS });
      logger.info("[worker-tick] janela encerrada", { requestId, ...r });
    } catch (err) {
      // O que falhou aqui falhou ANTES de pegar trabalho (env, banco fora): nenhum job
      // ficou com posse. O pg_cron chama de novo no próximo minuto.
      logger.error("[worker-tick] janela lançou", {
        requestId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // 200: o tipo `ok()` só admite 200/201/204. Quem chama (pg_net, Vercel Cron) só olha 2xx.
  return ok({ accepted: true }, { requestId });
}

export async function GET(req: NextRequest): Promise<Response> {
  return handle(req);
}

export async function POST(req: NextRequest): Promise<Response> {
  return handle(req);
}
