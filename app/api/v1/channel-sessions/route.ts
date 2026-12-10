import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/channel-sessions - lista os canais WhatsApp da org (do DB).
 *   Acessível a qualquer membro (usado pelo seletor do inbox e pela sidebar).
 * POST /api/v1/channel-sessions - conecta um NOVO número (cria a sessão com
 *   nome único e inicia no WAHA). Admin only.
 *
 * organization_id resolvido da sessão (cookie) ou da linha do token — nunca
 * do body.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { mfaEmDivida } from "@/lib/auth/server";
import { ok, fail } from "@/lib/api/wrappers";
import { loadAuthUser } from "@/lib/auth/server";
import { orgAtivaDaApi, requireRole } from "@/lib/auth/require-role";
import { resolveAuthDual, tetoDeEscritaDoToken } from "@/lib/api/auth-dual";
import { extractBearer } from "@/lib/mcp/auth";
import { ARCHIVED_AT, isColumnMissing, queryTolerantToMissingArchived } from "@/lib/channels/archived";
import { PROVIDERS_DE_MENSAGEM } from "@/lib/channels/capabilities";
import { createChannelSchema } from "@/lib/schemas/channels";
import { createClient } from "@/lib/supabase/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { traduzirLimiteDoPlano } from "@/lib/cobranca/limites";

export const dynamic = "force-dynamic";

/** Colunas que a lista de números entrega. `label_color` é acréscimo da #5469. */
export const CHANNEL_COLUMNS =
  "id, provider, waha_session_name, display_name, phone_number, status, status_reason, last_health_check_at, last_status_change_at, daily_message_limit, is_warmup_complete, created_at, metadata";

export const CHANNEL_COLUMNS_COM_COR = `${CHANNEL_COLUMNS}, label_color`;

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();

  // DOIS PORTÕES, UM CORPO (Spec 33, R3). O token `dsk_…` (escopo `mcp:read`,
  // papel membro) entra por `resolveAuthDual`; a sessão segue por
  // `loadAuthUser` + `orgAtivaDaApi` de sempre. A organização vem da linha do
  // token ou da sessão, nunca do path.
  if (extractBearer(req.headers.get("authorization"))) {
    const authz = await resolveAuthDual(req, {
      requestId,
      resource: "channel_sessions",
      role: "viewer",
      scope: "mcp:read",
    });
    if (!authz.ok) return authz.response;
    const teto = await tetoDeEscritaDoToken(authz, "channel_sessions", requestId);
    if (teto) return teto;
    return listarCanais(authz.supabase, authz.organizationId, requestId);
  }

  const user = await loadAuthUser();
  if (!user) return fail("unauthenticated", "Auth required.", 401, { requestId });
  const ativa = await orgAtivaDaApi(user, requestId);
  if (!ativa.ok) return ativa.response;
  const activeOrg = ativa.org;
  if (!activeOrg) return fail("forbidden_tenant", "Nenhuma organização ativa.", 403, { requestId });

  const supabase = await createClient();
  return listarCanais(supabase, activeOrg.orgId, requestId);
}

async function listarCanais(
  db: ReturnType<typeof createAdminClient>,
  organizationId: string,
  requestId: string,
): Promise<Response> {
  // Os `select` são LITERAIS (e não uma coluna por parâmetro): o Supabase infere
  // o tipo da linha do texto, e uma string variável cai em `GenericStringError`.
  // O filtro de mensagem e arquivado é o mesmo nos dois; o que muda é a coluna
  // da cor, que só existe depois da migration 9665.
  const consultaComCor = () =>
    db
      .from("channel_sessions")
      .select(CHANNEL_COLUMNS_COM_COR)
      .eq("organization_id", organizationId)
      // Só canal de MENSAGEM. A linha de chamada de voz (spec 18) mora na mesma
      // tabela, tem card próprio em Conexões e não tem `waha_session_name` nem
      // telefone: entrando aqui, ela vira um número a mais no seletor do inbox e
      // na barra lateral — sem nome, sem estado vigiado e sem para onde mandar.
      .in("provider", [...PROVIDERS_DE_MENSAGEM]);
  const consultaSemCor = () =>
    db
      .from("channel_sessions")
      .select(CHANNEL_COLUMNS)
      .eq("organization_id", organizationId)
      .in("provider", [...PROVIDERS_DE_MENSAGEM]);
  // Canais arquivados sobrevivem só como âncora das FKs RESTRICT
  // (conversations/messages). Para o usuário eles foram excluídos.
  //
  // Tolerante à coluna ausente porque esta é a PRIMEIRA tela de quem já tem
  // número ligado: num clone que subiu o código sem a migration 0106, o filtro
  // devolveria 42703 → 500 → "Nenhum número conectado ainda", convidando o
  // operador a parear de novo um número que já está no ar. Sem a coluna, nada
  // está arquivado, e a lista sem o filtro é a lista certa (ver lib/channels/archived).
  const comCor = await queryTolerantToMissingArchived(
    () => consultaComCor().is(ARCHIVED_AT, null).order("created_at", { ascending: true }),
    () => consultaComCor().order("created_at", { ascending: true }),
  );
  // `label_color` chegou depois do código (migration 9665) e segue a mesma
  // ordem de deploy. Num banco sem ela, o `select` inteiro volta 42703 — e a
  // lista de números some de TODAS as telas, não só do rótulo. A segunda
  // tentativa é a lista de antes: sem a cor, o rótulo fica com a derivada do id.
  const semAColunaDaCor = isColumnMissing(comCor.error, "label_color");
  const resultado = semAColunaDaCor
    ? await queryTolerantToMissingArchived(
        () => consultaSemCor().is(ARCHIVED_AT, null).order("created_at", { ascending: true }),
        () => consultaSemCor().order("created_at", { ascending: true }),
      )
    : comCor;
  if (resultado.error) return fail("internal_error", resultado.error.message, 500, { requestId });

  // O front lê JSON: o que importa daqui para baixo é o `metadata`, e as duas
  // ramificações (com e sem a coluna) não têm o mesmo tipo de linha.
  const linhas = (resultado.data ?? []) as Array<Record<string, unknown>>;
  const schemaOutdated = resultado.schemaOutdated || semAColunaDaCor;
  return ok(linhas.map((canal) => semConfiguracaoInterna(canal)), {
    requestId,
    ...(schemaOutdated ? { meta: { schema_outdated: true } } : {}),
  });
}

/**
 * Esta lista é de QUALQUER membro (seletor do inbox, barra lateral), e o
 * `metadata` do canal guarda configuração que não é de todo mundo — a lista de
 * números de teste da IA (`ai_test_phone_numbers`), que a própria rota
 * `ai-access` só mostra a quem pode editá-la, e o que mais entrar ali depois.
 * Daqui sai só o que a tela usa: `disabled` (o selo "Pausado", #2318).
 */
function semConfiguracaoInterna<T extends { metadata?: unknown }>(canal: T): T {
  const m = canal.metadata as Record<string, unknown> | null | undefined;
  return { ...canal, metadata: { disabled: m?.disabled === true } };
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("admin", {
    requestId,
    resource: "channel_sessions",
    allowPlatformAdmin: true,
  });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { user, org: activeOrg } = authz;
  if (await mfaEmDivida()) return fail("mfa_required", t("Confirme a verificação em duas etapas."), 403, { requestId });

  // WAHA (QR-paired sessions) was removed. WhatsApp connects through the Meta Cloud API
  // (see the Connections screen), which has its own routes.
  return fail(
    "channel_provider_removed",
    t("WhatsApp por QR code (WAHA) foi removido. Conecte o WhatsApp pela API oficial da Meta em Conexões."),
    410,
    { requestId },
  );
}
