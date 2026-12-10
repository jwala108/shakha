-- manifest: funções `fn_configurar_agendador`, `fn_desligar_agendador`, `fn_estado_do_agendador` e `fn_chamar_cron` — o agendamento das rotas de cron pelo `pg_cron` + `pg_net` do Supabase, para a instalação funcionar sem o contêiner `scheduler` (Vercel Hobby só aceita cron 1×/dia).
--
-- O self-host em Docker agenda as 55 rotas de `/api/v1/cron/*` com um crontab num
-- contêiner (`docker/scheduler/entrypoint.sh`). Em Vercel + Supabase não há contêiner, e o
-- Vercel Cron do plano gratuito (Hobby) só roda 1 vez por dia — insuficiente para o motor
-- de turnos e para as rotas de 1 minuto. O Supabase, porém, traz `pg_cron` (agenda) e
-- `pg_net` (HTTP assíncrono) já no plano gratuito.
--
-- Esta migration NÃO agenda nada sozinha: ela cria as funções, e quem instala roda UMA VEZ
--   select public.fn_configurar_agendador('https://seu-app.vercel.app', '<segredo>', 'gratis');
-- no SQL Editor do Supabase. O endereço e o segredo vão para o Vault (nunca para o git nem
-- para a definição do job); o job só guarda `select public.fn_chamar_cron('<rota>')`.
--
-- Nada aqui dá HTTP DENTRO de um gatilho: `pg_cron` roda o comando fora de qualquer
-- transação de negócio, e `net.http_get` só enfileira a chamada (assíncrono), então a
-- doutrina "trigger nunca faz HTTP" continua valendo.
--
-- Perfis: 'completo' reproduz a cadência do crontab do self-host; 'gratis' alivia o que não
-- é urgente (1 min -> 5 min, 5 min -> 15 min) e dispensa 3 rotas que não fazem sentido sem
-- Docker, para caber em 1.000.000 de invocações/mês da Vercel Hobby (medido: ~480 mil).

-- Chama uma rota de cron da instalação. É o que o job do pg_cron executa.
create or replace function public.fn_chamar_cron(p_caminho text)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url     text;
  v_segredo text;
begin
  select decrypted_secret into v_url
    from vault.decrypted_secrets where name = 'deskcomm_app_url';
  select decrypted_secret into v_segredo
    from vault.decrypted_secrets where name = 'deskcomm_cron_secret';

  if v_url is null or v_segredo is null then
    raise exception 'agendador não configurado: rode public.fn_configurar_agendador(url, segredo, perfil)'
      using errcode = '55000';
  end if;

  -- 60 s de espera pela resposta; a rota worker-tick responde na hora e trabalha depois.
  return net.http_get(
    url := rtrim(v_url, '/') || '/' || ltrim(p_caminho, '/'),
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_segredo),
    timeout_milliseconds := 60000
  );
end;
$$;

-- Liga o agendamento. Idempotente: rodar de novo troca o endereço/segredo e refaz os jobs.
create or replace function public.fn_configurar_agendador(
  p_url     text,
  p_segredo text,
  p_perfil  text default 'gratis'
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id      uuid;
  v_total   integer := 0;
  v_rota    record;
  v_agenda  text;
begin
  if p_url is null or p_url !~ '^https?://[^ ]+$' then
    raise exception 'p_url deve ser o endereço público do app, ex.: https://seu-app.vercel.app'
      using errcode = '22023';
  end if;
  if p_segredo is null or length(p_segredo) < 16 then
    raise exception 'p_segredo deve ter pelo menos 16 caracteres (é o mesmo valor de CRON_SECRET / INTERNAL_CRON_SECRET no app)'
      using errcode = '22023';
  end if;
  if p_perfil not in ('gratis', 'completo') then
    raise exception 'p_perfil deve ser gratis ou completo' using errcode = '22023';
  end if;

  execute 'create extension if not exists pg_cron';
  execute 'create extension if not exists pg_net with schema extensions';

  -- Vault: cria ou atualiza.
  select id into v_id from vault.secrets where name = 'deskcomm_app_url';
  if v_id is null then
    perform vault.create_secret(p_url, 'deskcomm_app_url', 'Endereço público do app (agendador)');
  else
    perform vault.update_secret(v_id, p_url);
  end if;
  select id into v_id from vault.secrets where name = 'deskcomm_cron_secret';
  if v_id is null then
    perform vault.create_secret(p_segredo, 'deskcomm_cron_secret', 'Segredo das rotas de cron (agendador)');
  else
    perform vault.update_secret(v_id, p_segredo);
  end if;

  -- Refaz do zero só os jobs desta instalação (prefixo `deskcomm:`).
  perform cron.unschedule(jobid) from cron.job where jobname like 'deskcomm:%';

  for v_rota in
    select rota, agenda_completa, agenda_gratis
      from (values
    ('prospecting', '* * * * *', '*/5 * * * *'),
    ('agent-dispatcher', '* * * * *', null),
    ('followup-flow-worker', '* * * * *', '* * * * *'),
    ('event-log-drain', '* * * * *', null),
    ('worker-tick', '* * * * *', '* * * * *'),
    ('routing-worker', '* * * * *', '* * * * *'),
    ('recover-stuck-messages', '*/5 * * * *', '*/5 * * * *'),
    ('recover-stuck-calls', '*/5 * * * *', null),
    ('proposta-travada', '* * * * *', '*/5 * * * *'),
    ('webhook-replay', '* * * * *', '* * * * *'),
    ('storage-redaction?limit=50', '*/5 * * * *', '*/15 * * * *'),
    ('snooze-watcher', '*/5 * * * *', '*/15 * * * *'),
    ('handoff-devolucao', '*/5 * * * *', '*/15 * * * *'),
    ('rodizio-devolucao', '*/5 * * * *', '*/15 * * * *'),
    ('media-leitura-adiada', '*/5 * * * *', '*/15 * * * *'),
    ('campaign-worker', '* * * * *', '* * * * *'),
    ('cadencia-worker', '* * * * *', '* * * * *'),
    ('mensagens-agendadas', '* * * * *', '* * * * *'),
    ('webhook-log-retention', '*/5 * * * *', '*/15 * * * *'),
    ('mcp-oauth-revogacao', '*/5 * * * *', '*/15 * * * *'),
    ('channel-health', '*/5 * * * *', '*/15 * * * *'),
    ('channel-pause-scheduler', '* * * * *', '*/5 * * * *'),
    ('contact-avatars', '*/10 * * * *', '*/10 * * * *'),
    ('agenda-google-refresh', '*/10 * * * *', '*/10 * * * *'),
    ('agenda-google-sync', '* * * * *', '*/5 * * * *'),
    ('agenda-microsoft-sync', '* * * * *', '*/5 * * * *'),
    ('agenda-google-push', '*/5 * * * *', '*/5 * * * *'),
    ('agenda-reminder', '*/5 * * * *', '*/5 * * * *'),
    ('amigo-sync', '*/5 * * * *', '*/15 * * * *'),
    ('task-reminder', '*/5 * * * *', '*/5 * * * *'),
    ('task-recurrence', '*/10 * * * *', '*/10 * * * *'),
    ('agenda-expira-pendentes', '*/15 * * * *', '*/15 * * * *'),
    ('risk-watcher', '*/15 * * * *', '*/15 * * * *'),
    ('case-stale-watcher', '7 * * * *', '7 * * * *'),
    ('contact-phones', '*/30 * * * *', '*/30 * * * *'),
    ('contact-names', '*/10 * * * *', '*/10 * * * *'),
    ('historico-import', '* * * * *', '*/5 * * * *'),
    ('contact-proposals-watcher', '17 * * * *', '17 * * * *'),
    ('followup-sem-agente', '23 * * * *', '23 * * * *'),
    ('contact-birthdays', '7 * * * *', '7 * * * *'),
    ('agenda-resumo-do-dia', '*/10 * * * *', '*/10 * * * *'),
    ('relatorio-operacao-diario', '*/15 * * * *', '*/15 * * * *'),
    ('lead-date-field-due', '23 * * * *', '23 * * * *'),
    ('lead-time-triggers', '37 * * * *', '37 * * * *'),
    ('cobranca', '43 * * * *', '43 * * * *'),
    ('canal-mudo-watcher', '50 5 * * *', '50 5 * * *'),
    ('lgpd-sla-watcher', '0 12 * * *', '0 12 * * *'),
    ('kb-conversations-batch', '30 3 * * *', '30 3 * * *'),
    ('sync-model-catalog', '15 4 * * *', '15 4 * * *'),
    ('data-retention', '40 4 * * *', '40 4 * * *'),
    ('proposal-expiry', '0 8 * * *', '0 8 * * *'),
    ('proposal-promised-not-created', '30 8 * * *', '30 8 * * *'),
    ('proposal-acceptance-rate', '0 6 * * 0', '0 6 * * 0'),
    ('media-retention', '20 5 * * *', '20 5 * * *'),
    ('recurring-entries', '50 5 * * *', '50 5 * * *'),
    ('catalog-feed-sync', '25 */2 * * *', '25 */2 * * *')
      ) as t(rota, agenda_completa, agenda_gratis)
  loop
    v_agenda := case when p_perfil = 'gratis' then v_rota.agenda_gratis else v_rota.agenda_completa end;
    if v_agenda is null then
      continue;
    end if;
    perform cron.schedule(
      'deskcomm:' || split_part(v_rota.rota, '?', 1),
      v_agenda,
      format('select public.fn_chamar_cron(%L)', 'api/v1/cron/' || v_rota.rota)
    );
    v_total := v_total + 1;
  end loop;

  return v_total;
end;
$$;

-- Desliga: remove os jobs `deskcomm:*` (não toca em outros jobs do projeto) e os segredos.
create or replace function public.fn_desligar_agendador()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_removidos integer := 0;
begin
  select count(*) into v_removidos from cron.job where jobname like 'deskcomm:%';
  perform cron.unschedule(jobid) from cron.job where jobname like 'deskcomm:%';
  delete from vault.secrets where name in ('deskcomm_app_url', 'deskcomm_cron_secret');
  return v_removidos;
end;
$$;

-- Diagnóstico de uma consulta: está configurado? roda? o app recusa (401/403)?
create or replace function public.fn_estado_do_agendador()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jobs       integer;
  v_configurou boolean;
  v_falhas     integer := null;
  v_respostas  integer := null;
begin
  select count(*) into v_jobs from cron.job where jobname like 'deskcomm:%';
  select exists (select 1 from vault.secrets where name = 'deskcomm_app_url')
     and exists (select 1 from vault.secrets where name = 'deskcomm_cron_secret')
    into v_configurou;
  begin
    -- Respostas HTTP da última hora (a tabela é do pg_net e se limpa sozinha em horas).
    select count(*) filter (where status_code is null or status_code >= 400), count(*)
      into v_falhas, v_respostas
      from net._http_response where created > now() - interval '1 hour';
  exception when undefined_table or invalid_schema_name then
    v_falhas := null;
  end;
  return jsonb_build_object(
    'segredos_no_vault', v_configurou,
    'jobs_agendados', v_jobs,
    'respostas_http_1h', v_respostas,
    'respostas_com_falha_1h', v_falhas
  );
end;
$$;

-- Função nova em `public` nasce exposta: fecha as DUAS origens e NÃO abre para ninguém —
-- quem roda é o dono do banco (SQL Editor) e o job do pg_cron. Nada daqui é para o app.
revoke execute on function public.fn_chamar_cron(text) from public, anon, authenticated, service_role;
revoke execute on function public.fn_configurar_agendador(text, text, text) from public, anon, authenticated, service_role;
revoke execute on function public.fn_desligar_agendador() from public, anon, authenticated, service_role;
revoke execute on function public.fn_estado_do_agendador() from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
