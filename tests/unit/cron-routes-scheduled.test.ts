import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { nomesAgendados, rotasNoCodigo } from "../helpers/agendador-pg-cron";

/**
 * TODA ROTA DE CRON EXISTE PARA SER CHAMADA POR ALGUÉM.
 *
 * O defeito que este teste existe para impedir já aconteceu e passou meses:
 * `risk-watcher`, `routing-worker` e `attendant-heartbeat` existiam, tinham
 * teste, tinham doc — e NINGUÉM AS AGENDAVA no self-host. O `risk-watcher` até
 * documentava a própria ausência no cabeçalho ("o kit precisa agendar esta
 * rota"), e a nota ficou lá sem virar linha de crontab.
 *
 * E o modo de falha é o pior: NÃO DÁ ERRO. A rota responde 200 quando alguém a
 * chama à mão, o teste unitário passa, o build passa — e a feature simplesmente
 * nunca acontece sozinha em produção. "Nada esfria" é indistinguível de "nada
 * esfriou ainda".
 *
 * A cerca é mecânica de propósito: compara o DIRETÓRIO (fonte da verdade do que
 * existe) com o CRONTAB do serviço `scheduler` (fonte da verdade do que roda).
 * Não pede disciplina de ninguém — quem criar uma rota nova sem agendá-la
 * descobre no CI, não seis meses depois pela ausência de um comportamento.
 */

const RAIZ = join(__dirname, "..", "..");
const rotasAgendadas = nomesAgendados;
const rotasNoCodigo_ = rotasNoCodigo;

describe("rotas de cron × agendamento no self-host", () => {
  it("o apparato consegue enxergar as duas listas (controle positivo)", () => {
    // Sem isto, um `readdir` que devolvesse [] ou um regex que não casasse nada
    // fariam o teste principal passar por vacuidade — "zero rotas não agendadas"
    // seria verdade e não significaria nada.
    expect(rotasNoCodigo_().length).toBeGreaterThan(0);
    expect(rotasAgendadas().length).toBeGreaterThan(0);
  });

  it("toda rota de cron do código está agendada no pg_cron", () => {
    const naoAgendadas = rotasNoCodigo_().filter((r) => !rotasAgendadas().includes(r));
    expect(
      naoAgendadas,
      `Rota(s) de cron sem linha no lista da migration 9682 (pg_cron): ` +
        `${naoAgendadas.join(", ")}. Num self-host elas NUNCA rodam, e a feature não dá erro — ` +
        `só não acontece. Adicione a linha (ou apague a rota, se ela morreu).`,
    ).toEqual([]);
  });

  it("todo agendamento aponta para uma rota que existe", () => {
    // A direção contrária: linha de crontab para rota apagada bate 404 a cada
    // minuto. O `curl -fsS` manda o CORPO para /dev/null, mas o status vai
    // para o STDERR e o `||` do entrypoint reporta a rota — ver
    // tests/shell/scheduler-entrypoint.test.sh (#1109): era o silêncio daqui
    // para baixo que escondia um cron quebrado.
    const orfas = rotasAgendadas().filter((r) => !rotasNoCodigo_().includes(r));
    expect(
      orfas,
      `Crontab agenda rota(s) que não existem mais: ${orfas.join(", ")}. ` +
        `O scheduler logaria o erro toda rodada, mas ninguém teria o que ler sem esta cerca.`,
    ).toEqual([]);
  });
});

describe("o segredo que um agendador externo manda", () => {
  it("lib/env.ts copia CRON_SECRET para INTERNAL_CRON_SECRET", () => {
    // Esta é a ÚNICA guarda dessa cópia no repositório. Para conferir em vez de
    // acreditar nesta linha:
    //
    //   git grep -l 'INTERNAL_CRON_SECRET = vercelCron'
    //
    // Se a saída for só `lib/env.ts` e este arquivo, apagar este `it` deixa a
    // cópia sem cerca nenhuma.
    //
    // A cópia não existe por causa de plano de hospedagem nenhum — existe porque
    // agendador externo que injeta `CRON_SECRET` no ambiente do app e chama a
    // rota com `Authorization: Bearer <CRON_SECRET>` é padrão de mercado, e
    // `lib/auth/cron-auth.ts` só confere o Bearer contra INTERNAL_CRON_SECRET e
    // INTERNAL_SECRET. Sem a cópia, quem agenda por esse caminho leva 403 em toda
    // rodada, e o `curl -fsS` do agendador manda o corpo para /dev/null: mesmo modo
    // de falha silencioso dos outros casos deste arquivo.
    //
    // O caminho oficial deste produto é outro: o `crond` do serviço `scheduler`
    // manda `Bearer $INTERNAL_SECRET` (a lista da migration 9682 (pg_cron)), que a
    // `autorizaCron` já aceita direto, sem passar por esta cópia.
    const fonte = readFileSync(join(RAIZ, "lib", "env.ts"), "utf8");
    expect(fonte).toContain("process.env.CRON_SECRET");
    expect(fonte).toContain("env.INTERNAL_CRON_SECRET = vercelCron");
  });
});
