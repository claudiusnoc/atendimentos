-- Migração aditiva e idempotente para acesso somente leitura da Claro (/claro).
-- ATENÇÃO: NÃO executada automaticamente. Revise e aplique no SQL Editor do Supabase
-- somente após aprovação explícita.
--
-- Objetivo:
--   1. Liberar leitura (SELECT apenas, ZERO INSERT/UPDATE/DELETE) para a role `anon`
--      na tabela `public.atendimentos` via RLS.
--   2. Manter `INSERT`, `UPDATE` e `DELETE` restritos estritamente a `authenticated`
--      (supervisores), preservando integralmente a operação atual da planilha.
--   3. Manter `public.tipologia_sites` fechada para `anon` (somente `authenticated`).
--   4. Garantir `public.atendimentos` na publicação `supabase_realtime` de forma
--      idempotente para atualizações em tempo real sem polling.

begin;

-- 1. Garante RLS habilitado em public.atendimentos (idempotente).
alter table public.atendimentos enable row level security;

-- 2. Privilégios mínimos explícitos para a role `anon`:
--    - Garante ausência de qualquer privilégio de escrita em `public.atendimentos`.
--    - Mantém `public.tipologia_sites` inacessível para `anon`.
--    - Concede apenas USAGE no schema `public` e SELECT em `public.atendimentos`.
--    - Não altera nenhum privilégio nem política da role `authenticated`.
revoke insert, update, delete, truncate, references, trigger on table public.atendimentos from anon;
revoke all on table public.tipologia_sites from anon;

grant usage on schema public to anon;
grant select on table public.atendimentos to anon;

-- 3. Política RLS de leitura exclusiva para o link direto da Claro (`anon`).
drop policy if exists atendimentos_claro_readonly on public.atendimentos;
create policy atendimentos_claro_readonly
  on public.atendimentos
  for select
  to anon
  using (true);

-- 4. Tabela leve opcional para sincronizar o supervisor ativo de cada regional
--    com a visualização da Claro em tempo real (sem alterar `atendimentos`).
create table if not exists public.regional_turnos (
  region text primary key check (region in ('BH', 'METRO', 'OESTE', 'NORTE/LESTE', 'SUL', 'ZONA DA MATA')),
  supervisor text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.atendimentos
  drop constraint if exists atendimentos_region_valid,
  add constraint atendimentos_region_valid
    check (region in ('BH', 'METRO', 'OESTE', 'NORTE/LESTE', 'SUL', 'ZONA DA MATA'));

alter table public.regional_turnos
  drop constraint if exists regional_turnos_region_check,
  add constraint regional_turnos_region_check
    check (region in ('BH', 'METRO', 'OESTE', 'NORTE/LESTE', 'SUL', 'ZONA DA MATA'));

insert into public.regional_turnos (region, supervisor)
values
  ('OESTE', 'ARTHUR GOMES'),
  ('NORTE/LESTE', 'PAULO DE FREITAS'),
  ('SUL', 'ADRIANO FRANCISCO'),
  ('ZONA DA MATA', 'MARCELO MIRANDA')
on conflict (region) do nothing;

alter table public.regional_turnos enable row level security;
revoke all on table public.regional_turnos from anon, authenticated;
grant select on table public.regional_turnos to anon, authenticated;
grant insert, update on table public.regional_turnos to authenticated;

drop policy if exists regional_turnos_read_all on public.regional_turnos;
create policy regional_turnos_read_all
  on public.regional_turnos
  for select
  to anon, authenticated
  using (true);

drop policy if exists regional_turnos_manage_auth on public.regional_turnos;
create policy regional_turnos_manage_auth
  on public.regional_turnos
  for all
  to authenticated
  using (true)
  with check (true);

-- 5. Habilita `public.atendimentos` e `public.regional_turnos` em `supabase_realtime` (idempotente).
do $$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
  ) then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'atendimentos'
    ) then
      alter publication supabase_realtime add table public.atendimentos;
    end if;
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'regional_turnos'
    ) then
      alter publication supabase_realtime add table public.regional_turnos;
    end if;
  end if;
end
$$;

commit;

-- =============================================================================
-- VERIFICAÇÃO DE SEGURANÇA (executar manualmente após aplicar a migração)
-- =============================================================================
--
-- 1) Confirmar que `anon` possui APENAS SELECT em `public.atendimentos`
--    e ZERO permissão de escrita (esperado: select=true, demais=false):
--
--    select
--      has_table_privilege('anon', 'public.atendimentos', 'SELECT') as anon_can_select,
--      has_table_privilege('anon', 'public.atendimentos', 'INSERT') as anon_can_insert,
--      has_table_privilege('anon', 'public.atendimentos', 'UPDATE') as anon_can_update,
--      has_table_privilege('anon', 'public.atendimentos', 'DELETE') as anon_can_delete;
--
-- 2) Confirmar que `anon` NÃO possui acesso a `public.tipologia_sites`
--    (esperado: todos false):
--
--    select
--      has_table_privilege('anon', 'public.tipologia_sites', 'SELECT') as anon_tipologia_select,
--      has_table_privilege('anon', 'public.tipologia_sites', 'INSERT') as anon_tipologia_insert,
--      has_table_privilege('anon', 'public.tipologia_sites', 'UPDATE') as anon_tipologia_update,
--      has_table_privilege('anon', 'public.tipologia_sites', 'DELETE') as anon_tipologia_delete;
--
-- 3) Confirmar que `authenticated` (supervisores) manteve SELECT/INSERT/UPDATE/DELETE
--    em `public.atendimentos` (esperado: todos true):
--
--    select
--      has_table_privilege('authenticated', 'public.atendimentos', 'SELECT') as auth_can_select,
--      has_table_privilege('authenticated', 'public.atendimentos', 'INSERT') as auth_can_insert,
--      has_table_privilege('authenticated', 'public.atendimentos', 'UPDATE') as auth_can_update,
--      has_table_privilege('authenticated', 'public.atendimentos', 'DELETE') as auth_can_delete;
--
-- 4) Confirmar políticas RLS ativas em `public.atendimentos`
--    (esperado: `atendimentos_claro_readonly` apenas FOR SELECT TO anon;
--     `atendimentos_manage_after_login` FOR ALL TO authenticated):
--
--    select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
--    from pg_policies
--    where schemaname = 'public'
--      and tablename in ('atendimentos', 'tipologia_sites')
--    order by tablename, policyname;
--
-- 5) Confirmar `public.atendimentos` na publicação `supabase_realtime`
--    (esperado: 1 linha retornada):
--
--    select pubname, schemaname, tablename
--    from pg_publication_tables
--    where pubname = 'supabase_realtime'
--      and schemaname = 'public'
--      and tablename = 'atendimentos';
