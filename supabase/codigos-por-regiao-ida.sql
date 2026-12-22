-- UM CÓDIGO POR REGIÃO (ida). Desfazer: codigos-por-regiao-volta.sql
-- NÃO roda sozinho. Só aplicar no SQL Editor do Supabase com aprovação do dono.
--
-- Antes: criar em Authentication > Users > Add user (marcando Auto Confirm User)
--   oeste@tempest.invalid, norte-leste@tempest.invalid, sul@tempest.invalid,
--   zona-da-mata@tempest.invalid. A senha de cada um é o código de 6 dígitos da região.
-- BH e METRO continuam na conta de sempre, com o código de sempre.
-- Muda só quem grava. A leitura (inclusive /claro) fica igual.
-- Os e-mails daqui e os do app.js (REGION_ACCOUNTS) precisam ser iguais.

begin;

-- Para aqui, sem mudar nada, se alguma conta não existir ou não estiver confirmada.
do $$
declare
  faltam text;
begin
  select string_agg(conta, ', ') into faltam
  from unnest(array[
    'claudius.rangel@eqsengenharia.com.br',
    'oeste@tempest.invalid',
    'norte-leste@tempest.invalid',
    'sul@tempest.invalid',
    'zona-da-mata@tempest.invalid'
  ]) as conta
  where not exists (
    select 1 from auth.users u
    where lower(u.email) = conta and u.email_confirmed_at is not null
  );
  if faltam is not null then
    raise exception 'Crie antes no painel (com Auto Confirm): %', faltam;
  end if;
end
$$;

-- A conta conectada pode gravar nesta região? Conta desconhecida ou anônima: não.
create or replace function public.conta_grava(regiao text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    case lower((select auth.jwt()) ->> 'email')
      when 'claudius.rangel@eqsengenharia.com.br' then regiao in ('BH', 'METRO')
      when 'oeste@tempest.invalid' then regiao = 'OESTE'
      when 'norte-leste@tempest.invalid' then regiao = 'NORTE/LESTE'
      when 'sul@tempest.invalid' then regiao = 'SUL'
      when 'zona-da-mata@tempest.invalid' then regiao = 'ZONA DA MATA'
    end,
    false
  );
$$;
revoke all on function public.conta_grava(text) from public, anon;
grant execute on function public.conta_grava(text) to authenticated;

-- Uma linha não muda de região pelo aplicativo (a conta de BH/METRO tem duas).
create or replace function public.regiao_fixa()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.region is distinct from old.region and current_user in ('authenticated', 'anon') then
    raise exception 'Uma linha não pode mudar de região (% para %).', old.region, new.region
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.regiao_fixa() from public, anon, authenticated;

drop trigger if exists atendimentos_regiao_fixa on public.atendimentos;
create trigger atendimentos_regiao_fixa
before update on public.atendimentos
for each row execute function public.regiao_fixa();

drop trigger if exists regional_turnos_regiao_fixa on public.regional_turnos;
create trigger regional_turnos_regiao_fixa
before update on public.regional_turnos
for each row execute function public.regiao_fixa();

-- atendimentos: leitura igual; gravação só na região da conta.
drop policy if exists atendimentos_manage_after_login on public.atendimentos;

drop policy if exists atendimentos_read_after_login on public.atendimentos;
create policy atendimentos_read_after_login
  on public.atendimentos for select to authenticated
  using (true);

drop policy if exists atendimentos_insert_region on public.atendimentos;
create policy atendimentos_insert_region
  on public.atendimentos for insert to authenticated
  with check (public.conta_grava(region));

drop policy if exists atendimentos_update_region on public.atendimentos;
create policy atendimentos_update_region
  on public.atendimentos for update to authenticated
  using (public.conta_grava(region))
  with check (public.conta_grava(region));

drop policy if exists atendimentos_delete_region on public.atendimentos;
create policy atendimentos_delete_region
  on public.atendimentos for delete to authenticated
  using (public.conta_grava(region));

-- regional_turnos: a leitura já vem de regional_turnos_read_all.
drop policy if exists regional_turnos_manage_auth on public.regional_turnos;

drop policy if exists regional_turnos_insert_region on public.regional_turnos;
create policy regional_turnos_insert_region
  on public.regional_turnos for insert to authenticated
  with check (public.conta_grava(region));

drop policy if exists regional_turnos_update_region on public.regional_turnos;
create policy regional_turnos_update_region
  on public.regional_turnos for update to authenticated
  using (public.conta_grava(region))
  with check (public.conta_grava(region));

commit;
