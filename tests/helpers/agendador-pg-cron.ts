import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * A lista de rotas de cron agendadas pelo `pg_cron` — a fonte da verdade do
 * "o que roda sozinho" desde que o scheduler em Docker saiu do produto.
 *
 * Vive na migration 9682 (`fn_configurar_agendador`): cada linha da lista
 * `values (...)` é `('rota', '<agenda completa>', '<agenda gratis>' | null)`.
 * Os testes de cadência leem a coluna "completa" (a cadência de referência);
 * os de presença aceitam a rota em qualquer perfil.
 */

const RAIZ = join(__dirname, "..", "..");
const DIR_MIGRATIONS = join(RAIZ, "supabase", "migrations");

export type RotaAgendada = {
  rota: string;
  completa: string;
  gratis: string | null;
};

function arquivoDaMigration(): string {
  const nome = readdirSync(DIR_MIGRATIONS).find((n) => n.includes("_9682_agendador_pelo_pg_cron"));
  if (!nome) throw new Error("migration 9682 (agendador pelo pg_cron) não encontrada");
  return join(DIR_MIGRATIONS, nome);
}

export function rotasAgendadas(): RotaAgendada[] {
  const sql = readFileSync(arquivoDaMigration(), "utf8");
  const achadas = sql.matchAll(
    /^\s*\('([a-z0-9-]+)(?:\?[^']*)?',\s*'([^']+)',\s*(?:'([^']+)'|null)\)/gm,
  );
  return [...achadas].map((m) => ({ rota: m[1]!, completa: m[2]!, gratis: m[3] ?? null }));
}

/** As rotas agendadas num perfil qualquer, sem repetição. */
export function nomesAgendados(): string[] {
  return [...new Set(rotasAgendadas().map((r) => r.rota))].sort();
}

/** Intervalo em minutos do campo de minuto do cron (`*` = 1, passo = N, fixo = 60). */
export function intervaloEmMinutos(rota: string, perfil: "completa" | "gratis" = "completa"): number | null {
  const item = rotasAgendadas().find((r) => r.rota === rota);
  const agenda = perfil === "completa" ? item?.completa : item?.gratis;
  if (!agenda) return null;
  const minuto = agenda.trim().split(/\s+/)[0] ?? "";
  if (minuto === "*") return 1;
  const passo = /^\*\/(\d+)$/.exec(minuto);
  if (passo?.[1]) return Number(passo[1]);
  if (/^\d+$/.test(minuto)) return 60;
  return null;
}

/** Rotas de cron que existem no código, lidas do disco. */
export function rotasNoCodigo(): string[] {
  return readdirSync(join(RAIZ, "app", "api", "v1", "cron"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}
