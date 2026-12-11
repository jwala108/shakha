/**
 * Sem Redis, a trava do debounce da indexação mora no Postgres (migration 9681).
 * Banco que não responde cai na memória — o reserva de sempre.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const pg = vi.hoisted(() => ({
  pegar: vi.fn(),
  apagar: vi.fn(),
}));

vi.mock("@/lib/env", () => ({
  env: { UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" },
}));
vi.mock("@/lib/rate-limit/armazenamento-postgres", () => ({
  postgresDisponivel: () => true,
  pegarTravaNoPostgres: pg.pegar,
  apagarNoPostgres: pg.apagar,
}));

describe("debounce sem Redis", () => {
  beforeEach(() => {
    vi.resetModules();
    pg.pegar.mockReset();
    pg.apagar.mockReset();
  });

  it("devolve o que o Postgres decidiu", async () => {
    pg.pegar.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const { acquireDebounce } = await import("./debounce");
    expect(await acquireDebounce("kb:1", 30)).toBe(true);
    expect(await acquireDebounce("kb:1", 30)).toBe(false);
  });

  it("banco fora do ar: trava em memória, segunda tentativa é recusada", async () => {
    pg.pegar.mockRejectedValue(new Error("fora"));
    const { acquireDebounce } = await import("./debounce");
    expect(await acquireDebounce("kb:2", 30)).toBe(true);
    expect(await acquireDebounce("kb:2", 30)).toBe(false);
  });

  it("soltar apaga no banco e nunca lança", async () => {
    pg.apagar.mockRejectedValue(new Error("fora"));
    const { releaseDebounce } = await import("./debounce");
    await expect(releaseDebounce("kb:3")).resolves.toBeUndefined();
    expect(pg.apagar).toHaveBeenCalledWith(["kb:3"]);
  });
});
