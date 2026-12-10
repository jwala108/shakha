import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ base: null as string | null, chave: ["sk", "test", "51HregistroDeTeste00"].join("_") as string | null }));
vi.mock("@/lib/cobranca/configuracao", () => ({
  chaveDoProvedor: async () => h.chave,
  segredoDoWebhook: async () => "token-do-aviso-do-efi-000000000000000",
}));
vi.mock("@/lib/cobranca/provedores/base-de-teste", () => ({ baseDeTesteDaCobranca: () => h.base }));
vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "https://crm.example.com" } }));

import { adaptador, modoDoProvedor } from "./index";
import { marcaDaInstalacao } from "./stripe";

const CLIENTE_ID = ["9f1c2a7e3b4d4e5f8a9b0c1d2e3f4a5b"].join("");
const SEGREDO_DO_CLIENTE = ["0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f"].join("");
const CHAVE_EFI = ["teste", CLIENTE_ID, SEGREDO_DO_CLIENTE].join(":");

const CHAVE_ASAAS = "$" + ["aact", "hmlg", "000MzkwODA2MWY2OGM3MWRlMDU2NWM3MzJlNzZmNGZhZGY6OjAwMDAw"].join("_");

function fetchQueGuarda() {
  const urls: string[] = [];
  const chaves: Array<string | null> = [];
  const f = (async (entrada: string | URL | Request, init?: RequestInit) => {
    urls.push(String(entrada));
    chaves.push(new Headers(init?.headers).get("access_token"));
    // Lista vazia nos dois dialetos: Stripe (`has_more`) e Asaas (`hasMore`, `totalCount`).
    return Response.json({ object: "list", data: [], has_more: false, hasMore: false, totalCount: 0, limit: 1, offset: 0 });
  }) as typeof fetch;
  return { f, urls, chaves };
}

beforeEach(() => {
  h.base = null;
  h.chave = ["sk", "test", "51HregistroDeTeste00"].join("_");
});

describe("registro dos adaptadores de cobrança", () => {
  it("stripe sem base de teste fala com a API oficial, sem tocar a rede ao montar", async () => {
    const { f, urls } = fetchQueGuarda();
    const s = adaptador("stripe", { fetch: f });
    expect(s.id).toBe("stripe");
    expect(urls).toEqual([]);
    expect(await s.testarChave()).toEqual({ ok: true, modo: "teste" });
    expect(urls[0]).toMatch(/^https:\/\/api\.stripe\.com\/v1\/customers\?/);
  });

  it("⭐ com a base de teste ligada, a chamada vai ao dublê em loopback, com o /v1", async () => {
    h.base = "http://127.0.0.1:3995";
    const { f, urls } = fetchQueGuarda();
    await adaptador("stripe", { fetch: f }).testarChave();
    expect(urls[0]).toMatch(/^http:\/\/127\.0\.0\.1:3995\/v1\/customers\?/);
  });

  it("a chave pode vir de quem chama (a Conexão testa a chave digitada antes de gravar)", async () => {
    h.chave = null;
    const { f } = fetchQueGuarda();
    const s = adaptador("stripe", { fetch: f, chave: async () => ["rk", "test", "51HdigitadaNaTela0"].join("_") });
    expect(await s.testarChave()).toEqual({ ok: true, modo: "teste" });
  });




  it("⭐ o endpoint nasce com a marca DESTA instalação (hash da origem do app)", async () => {
    const corpos: string[] = [];
    const f = (async (_e: string | URL | Request, init?: RequestInit) => {
      if (typeof init?.body === "string") corpos.push(init.body);
      return Response.json({ id: "we_1", secret: ["whsec", "x"].join("_"), object: "list", data: [] });
    }) as typeof fetch;
    await adaptador("stripe", { fetch: f }).prepararWebhook("https://crm.example.com/api/v1/webhooks/cobranca/stripe", "d@example.com");
    const marca = new URLSearchParams(corpos[0]).get("metadata[cobranca_do_revendedor]");
    expect(marca).toBe(marcaDaInstalacao("https://crm.example.com"));
  });

  it("⭐ provedor legado do banco (asaas, efi) não tem adaptador: erro claro na construção, não adaptador mudo", () => {
    expect(() => adaptador("asaas" as never)).toThrow(/sem adaptador/);
    expect(() => adaptador("efi" as never)).toThrow(/sem adaptador/);
  });

  it("modoDoProvedor de provedor legado é null", async () => {
    expect(await modoDoProvedor("asaas")).toBeNull();
  });
});
