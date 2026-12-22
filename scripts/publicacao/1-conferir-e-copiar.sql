-- SOMENTE LEITURA. Rodar no SQL Editor do Supabase, uma consulta por vez.
-- Usar ANTES e DEPOIS da publicação.

-- A) Contagem por regional (anotar o resultado).
select region, count(*) as linhas, max(updated_at) as ultima_alteracao
from public.atendimentos
group by rollup (region)
order by region nulls last;

-- B) O banco já aceita as 6 regionais? Se as duas regras listarem as 6, NÃO é preciso rodar SQL.
select conrelid::regclass as tabela, conname as regra, pg_get_constraintdef(oid) as definicao
from pg_constraint
where conname in ('atendimentos_region_valid', 'regional_turnos_region_check')
order by 1;

-- C) Cópia de segurança: devolve UMA célula com tudo. Baixar (Export > CSV ou JSON)
--    e guardar fora do repositório, porque contém nomes.
select json_build_object(
  'gerado_em', now(),
  'atendimentos', (select coalesce(json_agg(to_jsonb(a) order by a.region, a.ordem, a.id), '[]'::json) from public.atendimentos a),
  'regional_turnos', (select coalesce(json_agg(to_jsonb(t) order by t.region), '[]'::json) from public.regional_turnos t)
) as backup;
