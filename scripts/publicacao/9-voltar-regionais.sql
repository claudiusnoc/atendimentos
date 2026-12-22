-- SQL DE VOLTA de supabase/claro-readonly.sql. NÃO faz parte do roteiro normal.
--
-- Para voltar o SITE não é preciso rodar isto: a versão no ar (5043e20) funciona com o
-- banco aceitando 6 regionais (testado). Só use para devolver o banco a apenas BH e METRO.
--
-- O que desfaz: as duas regras de regional e as 4 linhas de supervisor das regionais novas.
-- O que NÃO desfaz: leitura da Claro, políticas, permissões e tempo real (já existiam antes).
-- Nunca apaga atendimento: se houver linha em regional nova, aborta sem mudar nada.

set lock_timeout = '3s';

begin;

do $$
begin
  if exists (select 1 from public.atendimentos where region not in ('BH', 'METRO')) then
    raise exception 'Há atendimentos fora de BH/METRO. Nada foi alterado.';
  end if;
end
$$;

-- Configuração (supervisor de turno), não são atendimentos. Faça a cópia de segurança antes.
delete from public.regional_turnos where region in ('OESTE', 'NORTE/LESTE', 'SUL', 'ZONA DA MATA');

alter table public.atendimentos
  drop constraint if exists atendimentos_region_valid,
  add constraint atendimentos_region_valid check (region in ('BH', 'METRO'));

alter table public.regional_turnos
  drop constraint if exists regional_turnos_region_check,
  add constraint regional_turnos_region_check check (region in ('BH', 'METRO'));

commit;
