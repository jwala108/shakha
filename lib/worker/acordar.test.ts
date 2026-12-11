/**
 * O chute que acorda o worker é otimização, nunca garantia: só vale em Vercel, não
 * dispara em rajada, e falha em silêncio (o pg_cron cobre no próximo minuto).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: "https://crm.exemplo.com/",
    INTERNAL_CRON_SECRET: "segredo-do-cron",
    INTERNAL_SECRET: "",
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

describe("acordarWorker", () => {
  const fetchFalso = vi.fn();

  beforeEach(async () => {
    vi.resetModules();
    fetchFalso.mockReset().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchFalso);
    vi.stubEnv("VERCEL", "1");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("chama a rota worker-tick com o segredo do cron", async () => {
    const { acordarWorker } = await import("./acordar");
    await acordarWorker(1_000_000);
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFalso.mock.calls[0]!;
    expect(url).toBe("https://crm.exemplo.com/api/v1/cron/worker-tick");
    expect((init as RequestInit).headers).toEqual({ authorization: "Bearer segredo-do-cron" });
  });

  it("uma rajada vira um chute só", async () => {
    const { acordarWorker } = await import("./acordar");
    await acordarWorker(1_000_000);
    await acordarWorker(1_003_000);
    await acordarWorker(1_020_000);
    expect(fetchFalso).toHaveBeenCalledTimes(2);
  });

  it("fora da Vercel (Docker, local) não faz nada: o worker 24/7 já está de pé", async () => {
    vi.stubEnv("VERCEL", "");
    const { acordarWorker } = await import("./acordar");
    await acordarWorker(1_000_000);
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("falha de rede é engolida", async () => {
    fetchFalso.mockRejectedValue(new Error("fora do ar"));
    const { acordarWorker } = await import("./acordar");
    await expect(acordarWorker(1_000_000)).resolves.toBeUndefined();
  });
});
