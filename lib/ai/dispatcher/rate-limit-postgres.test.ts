/**
 * SEM REDIS, O LIMITE VIVE NO POSTGRES (migration 9681).
 *
 * Numa função serverless (Vercel) o mapa em memória nasce vazio a cada invocação e
 * não limita nada. Sem Redis configurado, `checkRateLimit` e os irmãos têm de falar
 * com as funções `fn_limite_*`; e, se o banco não responder, cair na memória — a
 * mesma política do Redis fora do ar, nunca um 500 no login.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const pg = vi.hoisted(() => ({
  disponivel: true,
  contar: vi.fn(),
  ler: vi.fn(),
  penalizar: vi.fn(),
  restante: vi.fn(),
  apagar: vi.fn(),
}));

vi.mock("@/lib/env", () => ({
  env: { UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" },
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/rate-limit/armazenamento-postgres", () => ({
  postgresDisponivel: () => pg.disponivel,
  contarNoPostgres: pg.contar,
  lerNoPostgres: pg.ler,
  penalizarNoPostgres: pg.penalizar,
  restanteNoPostgres: pg.restante,
  apagarNoPostgres: pg.apagar,
}));

describe("limite de taxa sem Redis", () => {
  beforeEach(() => {
    vi.resetModules();
    pg.disponivel = true;
    for (const fn of [pg.contar, pg.ler, pg.penalizar, pg.restante, pg.apagar]) fn.mockReset();
  });

  it("conta no Postgres e respeita o teto", async () => {
    pg.contar.mockResolvedValueOnce(3).mockResolvedValueOnce(4);
    const { checkRateLimit } = await import("./rate-limit");
    const a = await checkRateLimit("login:ip", 3, 60);
    const b = await checkRateLimit("login:ip", 3, 60);
    expect(a).toMatchObject({ allowed: true, count: 3 });
    expect(b).toMatchObject({ allowed: false, count: 4 });
    expect(pg.contar).toHaveBeenCalledWith(expect.stringMatching(/^login:ip:\d+$/), 60);
  });

  it("banco fora do ar cai na memória do processo, sem lançar", async () => {
    pg.contar.mockRejectedValue(new Error("timeout"));
    const { checkRateLimit } = await import("./rate-limit");
    const a = await checkRateLimit("login:ip", 1, 60);
    const b = await checkRateLimit("login:ip", 1, 60);
    expect(a.allowed).toBe(true);
    expect(b.allowed).toBe(false);
  });

  it("sem Supabase configurado nem tenta o banco", async () => {
    pg.disponivel = false;
    const { checkRateLimit } = await import("./rate-limit");
    await checkRateLimit("x", 5, 60);
    expect(pg.contar).not.toHaveBeenCalled();
  });

  it("a leitura sem incremento e a penalidade também usam o Postgres", async () => {
    pg.ler.mockResolvedValue(2);
    pg.restante.mockResolvedValue(25);
    const { peekRateLimit, aplicarPenalidade, segundosDePenalidade, limparRateLimit } =
      await import("./rate-limit");
    expect(await peekRateLimit("b", 60)).toBe(2);
    await aplicarPenalidade("pen", 30);
    expect(pg.penalizar).toHaveBeenCalledWith("pen", 30);
    expect(await segundosDePenalidade("pen")).toBe(30); // o maior entre o banco (25) e a memória (30)
    await limparRateLimit("b", [60]);
    expect(pg.apagar).toHaveBeenCalledTimes(1);
  });
});
