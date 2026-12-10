-- manifest: tabela `rate_limit_counters` + funções `fn_limite_*` — contador de limite de taxa e trava de debounce no Postgres, para a instalação funcionar sem Redis (Vercel + Supabase).
--
-- Hoje o limite de taxa (`lib/ai/dispatcher/rate-limit.ts`) e o debounce da indexação
-- (`lib/ai/rag/debounce.ts`) falam com um Redis (Upstash, ou o contêiner `srh` no
-- self-host). Quem hospeda só em Vercel + Supabase não tem esse Redis, e o caminho de
-- reserva era um mapa em memória por processo — que numa função serverless não limita
-- nada (cada invocação nasce vazia).
--
-- Esta migration dá ao módulo um segundo armazenamento: uma tabela de contadores com
-- prazo e cinco funções atômicas. O Redis continua valendo quando configurado; sem ele,
-- o Postgres passa a ser o armazenamento, e a memória fica só como último recurso.
--
-- Tabela da INSTALAÇÃO (sem organization_id): a chave já carrega o balde
-- (`login:<ip>`, `ai-runs:<org>:<janela>` …) e o conteúdo é contagem, nunca dado de
-- cliente. RLS ligada sem policy, grants só para o service_role — o mesmo desenho de
-- `platform_config`.

create table if not exists public.rate_limit_counters (
  chave      text        primary key,
  contagem   integer     not null default 1,
  expira_em  timestamptz not null
);

comment on table public.rate_limit_counters is
  'Contadores de limite de taxa e travas de debounce, com prazo (migration 9681). Substitui o Redis quando a instalação não o tem. Da INSTALAÇÃO, sem organization_id: a chave carrega o balde e a linha só guarda contagem. Server-side only: RLS ligada sem policy, grants só do service_role. Varrida por fn_limite_contar (amostragem de 1%).';

create index if not exists idx_rate_limit_counters_expira_em
  on public.rate_limit_counters (expira_em);

alter table public.rate_limit_counters enable row level security;

-- As duas origens de grant (default privileges do baseline + dono): ver 0341.
revoke all on public.rate_limit_counters from public, anon, authenticated;
grant select, insert, update, delete on public.rate_limit_counters to service_role;

-- Conta uma chamada na janela. Atômico: o `on conflict` serializa por chave, então dois
-- pedidos simultâneos nunca leem o mesmo valor. Janela vencida reinicia em 1.
create or replace function public.fn_limite_contar(p_chave text, p_janela_seg integer)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_contagem integer;
begin
  if p_chave is null or length(p_chave) = 0 or p_janela_seg is null or p_janela_seg <= 0 then
    raise exception 'fn_limite_contar: chave e janela positiva são obrigatórias' using errcode = '22023';
  end if;

  insert into public.rate_limit_counters as c (chave, contagem, expira_em)
  values (p_chave, 1, now() + make_interval(secs => p_janela_seg))
  on conflict (chave) do update
    set contagem  = case when c.expira_em <= now() then 1 else c.contagem + 1 end,
        expira_em = case when c.expira_em <= now()
                         then now() + make_interval(secs => p_janela_seg)
                         else c.expira_em end
  returning contagem into v_contagem;

  -- Varredura por amostragem: 1% das chamadas apaga o que venceu há mais de 1 hora.
  -- Sem ela a tabela cresceria uma linha por balde por janela, para sempre.
  if random() < 0.01 then
    delete from public.rate_limit_counters where expira_em < now() - interval '1 hour';
  end if;

  return v_contagem;
end;
$$;

-- Lê sem incrementar. Janela vencida = 0.
create or replace function public.fn_limite_ler(p_chave text)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select contagem from public.rate_limit_counters where chave = p_chave and expira_em > now()),
    0
  );
$$;

-- Penalidade com prazo próprio: "bloqueado pelos próximos N segundos a partir de AGORA".
create or replace function public.fn_limite_penalizar(p_chave text, p_segundos integer)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_chave is null or length(p_chave) = 0 or p_segundos is null or p_segundos <= 0 then
    return;
  end if;
  insert into public.rate_limit_counters (chave, contagem, expira_em)
  values (p_chave, 1, now() + make_interval(secs => p_segundos))
  on conflict (chave) do update
    set contagem = 1, expira_em = excluded.expira_em;
end;
$$;

-- Segundos que ainda restam do prazo da chave. 0 = livre.
create or replace function public.fn_limite_restante(p_chave text)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select ceil(extract(epoch from (expira_em - now())))::integer
       from public.rate_limit_counters
      where chave = p_chave and expira_em > now()),
    0
  );
$$;

-- Apaga chaves (o desbloqueio). Devolve quantas linhas saíram.
create or replace function public.fn_limite_apagar(p_chaves text[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_apagadas integer;
begin
  delete from public.rate_limit_counters where chave = any (p_chaves);
  get diagnostics v_apagadas = row_count;
  return v_apagadas;
end;
$$;

-- Trava de uso único com prazo (o `SET NX EX` do debounce). true = pegou a trava;
-- false = alguém a segura e ela ainda não venceu.
create or replace function public.fn_limite_pegar_trava(p_chave text, p_ttl_seg integer)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pegou boolean;
begin
  if p_chave is null or length(p_chave) = 0 or p_ttl_seg is null or p_ttl_seg <= 0 then
    raise exception 'fn_limite_pegar_trava: chave e prazo positivo são obrigatórios' using errcode = '22023';
  end if;

  insert into public.rate_limit_counters as c (chave, contagem, expira_em)
  values (p_chave, 1, now() + make_interval(secs => p_ttl_seg))
  on conflict (chave) do update
    set contagem = 1, expira_em = excluded.expira_em
    where c.expira_em <= now()
  returning true into v_pegou;

  return coalesce(v_pegou, false);
end;
$$;

-- Função nova em `public` nasce exposta: fecha as DUAS origens e abre só para o servidor.
revoke execute on function public.fn_limite_contar(text, integer) from public, anon, authenticated;
revoke execute on function public.fn_limite_ler(text) from public, anon, authenticated;
revoke execute on function public.fn_limite_penalizar(text, integer) from public, anon, authenticated;
revoke execute on function public.fn_limite_restante(text) from public, anon, authenticated;
revoke execute on function public.fn_limite_apagar(text[]) from public, anon, authenticated;
revoke execute on function public.fn_limite_pegar_trava(text, integer) from public, anon, authenticated;

grant execute on function public.fn_limite_contar(text, integer) to service_role;
grant execute on function public.fn_limite_ler(text) to service_role;
grant execute on function public.fn_limite_penalizar(text, integer) to service_role;
grant execute on function public.fn_limite_restante(text) to service_role;
grant execute on function public.fn_limite_apagar(text[]) to service_role;
grant execute on function public.fn_limite_pegar_trava(text, integer) to service_role;

notify pgrst, 'reload schema';
