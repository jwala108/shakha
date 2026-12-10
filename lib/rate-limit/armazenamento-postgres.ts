/**
 * Armazenamento de limite de taxa e de trava de debounce no Postgres.
 *
 * Existe para a instalação que não tem Redis (Vercel + Supabase): numa função
 * serverless o mapa em memória nasce vazio a cada invocação e não limita nada.
 * As funções SQL são as da migration 9681 (`fn_limite_*`) — atômicas e só do
 * service_role. O Redis continua valendo quando configurado; quem escolhe é
 * `lib/ai/dispatcher/rate-limit.ts`.
 *
 * Toda chamada tem prazo próprio: banco lento não pode segurar o login. Quem
 * chama trata a rejeição caindo para a memória, igual faz com o Redis.
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";

/** Teto nosso para a ida ao banco. */
const PRAZO_MS = 2_000;

/** O Postgres só serve de armazenamento se a instalação sabe falar com o Supabase. */
export function postgresDisponivel(): boolean {
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
}

async function chamar<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await createAdminClient()
    .rpc(fn, args)
    .abortSignal(AbortSignal.timeout(PRAZO_MS));
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

export async function contarNoPostgres(chave: string, janelaSeg: number): Promise<number> {
  return Number(await chamar<number>("fn_limite_contar", { p_chave: chave, p_janela_seg: janelaSeg }));
}

export async function lerNoPostgres(chave: string): Promise<number> {
  return Number(await chamar<number>("fn_limite_ler", { p_chave: chave }));
}

export async function penalizarNoPostgres(chave: string, segundos: number): Promise<void> {
  await chamar<null>("fn_limite_penalizar", { p_chave: chave, p_segundos: segundos });
}

export async function restanteNoPostgres(chave: string): Promise<number> {
  return Number(await chamar<number>("fn_limite_restante", { p_chave: chave }));
}

export async function apagarNoPostgres(chaves: readonly string[]): Promise<void> {
  await chamar<number>("fn_limite_apagar", { p_chaves: [...chaves] });
}

export async function pegarTravaNoPostgres(chave: string, ttlSeg: number): Promise<boolean> {
  return (await chamar<boolean>("fn_limite_pegar_trava", { p_chave: chave, p_ttl_seg: ttlSeg })) === true;
}
