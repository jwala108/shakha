import { describe, expect, it, vi } from "vitest";

import { capacidadesDaOrganizacao, capacidadesLigadas } from "./capacidades";

describe("capacidadesLigadas — só o booleano true liga", () => {
  it("proposals.enabled === true liga propostas, com o módulo da instalação ligado", () => {
    expect(capacidadesLigadas({ proposals: { enabled: true } }, ["propostas"])).toEqual(["propostas"]);
  });
  it("false, ausente, string e lixo: desligado, sem lançar", () => {
    for (const s of [
      { proposals: { enabled: false } },
      { proposals: {} },
      {},
      null,
      undefined,
      "x",
      [],
      { proposals: { enabled: "true" } },
      { proposals: "ligado" },
    ]) {
      expect(capacidadesLigadas(s, ["propostas"]), JSON.stringify(s)).toEqual([]);
    }
  });
  it("a capacidade do produto liga só com settings.catalogo.capacidade === true, sem módulo", () => {
    expect(capacidadesLigadas({ catalogo: { capacidade: true } }, [])).toEqual(["capacidade_do_produto"]);
    for (const s of [{ catalogo: { capacidade: false } }, { catalogo: { capacidade: "true" } }, { catalogo: true }, {}, null]) {
      expect(capacidadesLigadas(s, []), JSON.stringify(s)).toEqual([]);
    }
  });
  // Doc 79: com a chave da INSTALAÇÃO desligada, a da empresa não liga nada.
  it("módulo da instalação desligado: a empresa ligada não conta", () => {
    expect(capacidadesLigadas({ proposals: { enabled: true } }, [])).toEqual([]);
    expect(capacidadesLigadas({ proposals: { enabled: true } }, ["banco_externo"])).toEqual([]);
  });
});

describe("capacidadesLigadas — apresentação do catálogo", () => {
  it("settings.catalogo.apresentacao === true liga, sem depender de módulo da instalação", () => {
    expect(capacidadesLigadas({ catalogo: { apresentacao: true } }, [])).toEqual(["apresentacao_do_catalogo"]);
  });
  it("nasce desligada: ausente, false, string e lixo não ligam", () => {
    for (const s of [
      {},
      null,
      { catalogo: {} },
      { catalogo: { apresentacao: false } },
      { catalogo: { apresentacao: "true" } },
      { catalogo: "ligado" },
    ]) {
      expect(capacidadesLigadas(s, []), JSON.stringify(s)).toEqual([]);
    }
  });
});

/**
 * Banco falso das leituras: a linha da organização, `platform_config` e — desde a
. Cada tabela responde o seu, porque o
 * filtro de telefonia lê a terceira e um banco que devolvesse a mesma coisa para
 * todas esconderia justamente o caso que o teste precisa distinguir.
 */
function dbQueDevolve(
  resultado: { data: unknown; error: unknown } | Error,
  chaves: Array<{ chave: string; valor: string }> = [{ chave: "MODULO_PROPOSTAS", valor: "ligado" }],
) {
  const maybeSingle = vi.fn(async () => {
    if (resultado instanceof Error) throw resultado;
    return resultado;
  });
  const eq = vi.fn(() => ({ maybeSingle }));
  const inFn = vi.fn(async () => ({ data: chaves, error: null }));
  const select = vi.fn(() => ({ eq, in: inFn }));
  const from = vi.fn((tabela: string) => {
    return { select };
  });
  return { db: { from } as never, from, select, eq };
}

describe("capacidadesDaOrganizacao — falha fechada", () => {
  it("lê a linha da própria organização", async () => {
    const { db, from, eq } = dbQueDevolve({ data: { settings: { proposals: { enabled: true } } }, error: null });
    expect(await capacidadesDaOrganizacao(db, "org-1")).toEqual(["propostas"]);
    expect(from).toHaveBeenCalledWith("organizations");
    expect(from).toHaveBeenCalledWith("platform_config");
    expect(eq).toHaveBeenCalledWith("id", "org-1");
  });
  it("⭐ empresa ligada, instalação sem a linha MODULO_PROPOSTAS: nenhuma", async () => {
    const { db } = dbQueDevolve({ data: { settings: { proposals: { enabled: true } } }, error: null }, []);
    expect(await capacidadesDaOrganizacao(db, "org-1")).toEqual([]);
  });
  it("empresa ligada, instalação com MODULO_PROPOSTAS = desligado: nenhuma", async () => {
    const { db } = dbQueDevolve({ data: { settings: { proposals: { enabled: true } } }, error: null }, [
      { chave: "MODULO_PROPOSTAS", valor: "desligado" },
    ]);
    expect(await capacidadesDaOrganizacao(db, "org-1")).toEqual([]);
  });
  it("erro do banco = nenhuma capacidade", async () => {
    const { db } = dbQueDevolve({ data: null, error: { message: "boom" } });
    expect(await capacidadesDaOrganizacao(db, "org-1")).toEqual([]);
  });
  it("exceção = nenhuma capacidade, sem relançar", async () => {
    const { db } = dbQueDevolve(new Error("rede"));
    await expect(capacidadesDaOrganizacao(db, "org-1")).resolves.toEqual([]);
  });
  it("organização inexistente = nenhuma", async () => {
    const { db } = dbQueDevolve({ data: null, error: null });
    expect(await capacidadesDaOrganizacao(db, "org-1")).toEqual([]);
  });
});

/** #4075 — a conta social conectada é o sinal; não há chave a ligar. */
describe("capacidadesLigadas — rede social pelo sinal da conexão (#4075)", () => {
  it("sem conta social conectada, a capacidade não existe; com ela, entra na lista", () => {
    expect(capacidadesLigadas({}, [])).toEqual([]);
    expect(capacidadesLigadas({}, [], true)).toEqual(["rede_social"]);
  });
});
