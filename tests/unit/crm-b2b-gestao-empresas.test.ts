/**
 * Gestão B2B de empresas: exclusão segura — soma audit, devolve o que foi apagado, 404 quando a
 * empresa não existe, 409 com a contagem quando há pessoas vinculadas e 409 se uma FK sem
 * cascade recusar (23503).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async () => undefined),
}));
vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), info: vi.fn() },
}));
import { audit } from "@/lib/audit";
import { deleteCompanyHandler } from "@/lib/crm-b2b/companies-handler";
import type { HandlerCtx } from "@/lib/api/handlers/types";

const ORG = "11111111-1111-4111-8111-111111111111";
const EMPRESA = "22222222-2222-4222-8222-222222222222";
const CNPJ_NORMALIZADO = "33547054000120";
const CNPJ_FORMATADO = "33.547.054/0001-20";

const CTX: HandlerCtx = {
  organization_id: ORG,
  actor: { type: "user", id: "u-1", role: "manager" },
  requestId: "req-test",
  idioma: "pt-BR",
};

function bancoDeLeitura(data: unknown, error: unknown = null) {
  const leitura = {
    eq: () => leitura,
    maybeSingle: async () => ({ data, error }),
  };
  return { from: () => ({ select: () => leitura }) };
}

/** Banco falso para enriquecimento: captura os payloads de UPDATE. */
function bancoDeEnrich(linha: unknown, updates: Record<string, unknown>[]) {
  const leitura = {
    eq: () => leitura,
    maybeSingle: async () => ({ data: linha, error: null }),
  };
  const from = (tabela: string) => {
    if (tabela !== "companies") throw new Error(`tabela inesperada: ${tabela}`);
    const escrita = {
      eq: () => escrita,
    };
    return {
      select: () => leitura,
      update: (valores: Record<string, unknown>) => {
        updates.push(valores);
        return escrita;
      },
    };
  };
  return { from } as never;
}

/**
 * Banco falso para exclusão: `company_people` responde a contagem pedida e
 * `companies` lê a empresa e registra se o DELETE foi chamado. Igual ao
 * builder do Supabase, `.delete()` é síncrono e a cadeia de `.eq()` só
 * resolve quando a promise é awaited.
 */
function bancoDeExclusao(opts: { vinculos: number; erroDoDelete?: unknown }) {
  const deletes: string[] = [];
  const banco = {
    from: (tabela: string) => {
      if (tabela === "company_people") {
        const contagem = {
          eq: () => contagem,
          then: (resolve: (v: unknown) => unknown) =>
            resolve({ count: opts.vinculos, error: null }),
        };
        return { select: () => contagem };
      }
      if (tabela !== "companies") throw new Error(`tabela inesperada: ${tabela}`);
      const leitura = {
        eq: () => leitura,
        maybeSingle: async () => ({
          data: { id: EMPRESA, trade_name: "Acme", legal_name: "ACME LTDA" },
          error: null,
        }),
      };
      return {
        select: () => leitura,
        delete: () => {
          deletes.push(tabela);
          return { eq: () => ({ eq: async () => ({ error: opts.erroDoDelete ?? null }) }) };
        },
      };
    },
  };
  return { banco: banco as never, deletes };
}

describe("exclusão segura de empresa", () => {
  beforeEach(() => vi.clearAllMocks());

  it("apaga, soma audit e devolve o que foi removido", async () => {
    const { banco, deletes } = bancoDeExclusao({ vinculos: 0 });
    const r = await deleteCompanyHandler(banco, CTX, "u-1", EMPRESA);
    expect(r.deleted).toBe(true);
    expect(r.legal_name).toBe("ACME LTDA");
    expect(deletes).toEqual(["companies"]);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "companies.deleted", resourceId: EMPRESA }),
    );
  });

  it("404 quando a empresa não existe", async () => {
    await expect(
      deleteCompanyHandler(bancoDeLeitura(null) as never, CTX, "u-1", EMPRESA),
    ).rejects.toMatchObject({ status: 404 });
  });

  // company_people tem ON DELETE CASCADE para companies: no banco real o
  // DELETE nunca devolve 23503, ele apaga os vínculos. A recusa tem de vir
  // da contagem, ANTES do delete.
  it("409 com a contagem quando há pessoas vinculadas — e o DELETE não é chamado", async () => {
    const { banco, deletes } = bancoDeExclusao({ vinculos: 2 });
    await expect(deleteCompanyHandler(banco, CTX, "u-1", EMPRESA)).rejects.toMatchObject({
      status: 409,
      code: "conflict",
      message: expect.stringContaining("2 pessoa(s)"),
    });
    expect(deletes).toEqual([]);
    expect(audit).not.toHaveBeenCalled();
  });

  it("409 quando uma FK sem cascade recusa (23503) — rede", async () => {
    const { banco } = bancoDeExclusao({
      vinculos: 0,
      erroDoDelete: { code: "23503", message: "violates FK" },
    });
    await expect(deleteCompanyHandler(banco, CTX, "u-1", EMPRESA)).rejects.toMatchObject({
      status: 409,
      code: "conflict",
    });
    expect(audit).not.toHaveBeenCalled();
  });
});
