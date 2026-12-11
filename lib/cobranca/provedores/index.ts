/**
 * O REGISTRO DOS ADAPTADORES DE COBRANÇA (spec cobrança do revendedor §6.4).
 *
 * Um só lugar monta o adaptador de produção: a chave lida a CADA uso pela
 * configuração (que só aceita o que a tela de Cobrança gravou) e a base de
 * teste, que só existe em bancada. Hoje só a Stripe tem adaptador; "asaas" e "efi"
 * sobram como valores legados do banco e dão erro claro.
 *
 * Provedor fora da união é ERRO na construção, não `undefined`: quem chama tem
 * um provedor validado (zod) ou uma coluna com CHECK, e um adaptador mudo
 * viraria `TypeError` longe da causa.
 */
import { chaveDoProvedor } from "@/lib/cobranca/configuracao";
import { env } from "@/lib/env";

import { baseDeTesteDaCobranca } from "./base-de-teste";
import type { AdaptadorDeCobranca, Modo, ProvedorDeCobranca } from "./contrato";
import { criarAdaptadorStripe, marcaDaInstalacao, modoDaChaveStripe } from "./stripe";

export interface OpcoesDoAdaptador {
  fetch?: typeof fetch;
  /** Só a Conexão usa: testa a chave DIGITADA antes de gravá-la. */
  chave?: () => Promise<string | null>;
}

export function adaptador(id: ProvedorDeCobranca, opcoes: OpcoesDoAdaptador = {}): AdaptadorDeCobranca {
  const teste = baseDeTesteDaCobranca();
  const comum = {
    lerChave: opcoes.chave ?? (() => chaveDoProvedor(id)),
    fetch: opcoes.fetch,
    marca: marcaDaInstalacao(env.NEXT_PUBLIC_APP_URL ?? ""),
  };
  switch (id) {
    case "stripe":
      return criarAdaptadorStripe({ ...comum, baseUrl: teste === null ? undefined : `${teste}/v1` });
    default:
      throw new Error(`provedor de cobrança sem adaptador (removido): ${String(id)}`);
  }
}

/** O modo da chave GRAVADA (teste ou produção). `null` = nada gravado, ou prefixo desconhecido. */
export async function modoDoProvedor(id: ProvedorDeCobranca): Promise<Modo | null> {
  const chave = await chaveDoProvedor(id);
  if (chave === null) return null;
  if (id === "stripe") return modoDaChaveStripe(chave);
  return null;
}
