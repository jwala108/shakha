/**
 * A rota worker-tick roda o motor de turnos (gasta IA, envia mensagem): sem o segredo
 * do cron ela recusa ANTES de qualquer trabalho, e nunca importa o motor para responder 403.
 */
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const janela = vi.hoisted(() => vi.fn());

vi.mock("@/lib/env", () => ({
  env: { INTERNAL_CRON_SECRET: "segredo-do-cron", INTERNAL_SECRET: "" },
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/workers/agent-worker/main", () => ({ rodarJanelaDoWorker: janela }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => Promise<void>) => void fn(),
}));

describe("GET /api/v1/cron/worker-tick", () => {
  it("recusa sem segredo e não roda janela", async () => {
    const { GET } = await import("@/app/api/v1/cron/worker-tick/route");
    const res = await GET(new NextRequest("http://localhost/api/v1/cron/worker-tick"));
    expect(res.status).toBe(403);
    expect(janela).not.toHaveBeenCalled();
  });

  it("com o segredo certo responde e roda uma janela", async () => {
    janela.mockResolvedValue({ resultado: "concluida", motivo: "ocioso", duracaoMs: 7000 });
    const { GET } = await import("@/app/api/v1/cron/worker-tick/route");
    const res = await GET(
      new NextRequest("http://localhost/api/v1/cron/worker-tick", {
        headers: { authorization: "Bearer segredo-do-cron" },
      }),
    );
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(janela).toHaveBeenCalledTimes(1));
    expect(janela).toHaveBeenCalledWith({ claimMs: 200_000, graceMs: 70_000 });
  });

  it("cabe nos 300 s do plano gratuito da Vercel", async () => {
    const mod = await import("@/app/api/v1/cron/worker-tick/route");
    expect(mod.maxDuration).toBeLessThanOrEqual(300);
    expect(200_000 + 70_000).toBeLessThan(mod.maxDuration * 1000);
  });
});
