-- UM CÓDIGO POR REGIÃO (volta): qualquer conta conectada volta a gravar em todas as regiões,
-- como antes de codigos-por-regiao-ida.sql. Não apaga linhas nem contas.
-- Atenção: depois da volta, as quatro contas regionais também gravam em qualquer região.

begin;

drop trigger if exists atendimentos_regiao_fixa on public.atendimentos;
drop trigger if exists regional_turnos_regiao_fixa on public.regional_turnos;

drop policy if exists atendimentos_read_after_login on public.atendimentos;
drop policy if exists atendimentos_insert_region on public.atendimentos;
drop policy if exists atendimentos_update_region on public.atendimentos;
drop policy if exists atendimentos_delete_region on public.atendimentos;
drop policy if exists regional_turnos_insert_region on public.regional_turnos;
drop policy if exists regional_turnos_update_region on public.regional_turnos;

drop function if exists public.conta_grava(text);
drop function if exists public.regiao_fixa();

drop policy if exists atendimentos_manage_after_login on public.atendimentos;
create policy atendimentos_manage_after_login
  on public.atendimentos for all to authenticated
  using (true)
  with check (true);

drop policy if exists regional_turnos_manage_auth on public.regional_turnos;
create policy regional_turnos_manage_auth
  on public.regional_turnos for all to authenticated
  using (true)
  with check (true);

commit;
