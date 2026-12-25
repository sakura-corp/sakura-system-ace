-- Sakura System — AutoCenter Edition
-- Migration 0119: o custo do cadastro de peças e de serviços por função, pra
-- quem tem "Ver custo e lucro" (Leva 9 · onda 0 · 0.13, #1328). Parte 1 de 2:
-- SÓ ACRESCENTA.
--
-- classe: expandir
-- compativel-com: 0.9.68
-- degradacao-no-anterior: nenhuma: funções novas
-- contrato-do-anterior: estoque-le-e-grava
--
-- NUMERAÇÃO. Vem depois da 0118; confirmar o número na hora do merge. A 0120 (a tranca) anda sempre depois desta. As duas
-- dependem de `operador_ve_custo()`, da 0117 (#1327).
--
-- O QUE FAZ. Duas funções de leitura. Nada muda pra versão 0.9.69: nenhuma
-- coluna, policy ou função existente é alterada.
--   • `custo_das_pecas(peças)`: exige ver custo E poder ler o cadastro de peças
--     (Estoque, Relações ou Funcionários, a mesma regra da 0074). Sem a lista,
--     devolve todas.
--   • `custo_dos_servicos()`: exige ver custo e ser operador ativo com loja (o
--     cadastro de serviços é lido por todos eles, 0102).
--
-- Idempotente: seguro rodar de novo.

drop function if exists custo_das_pecas(uuid[]);
create function custo_das_pecas(p_pecas uuid[] default null)
returns table (id uuid, custo numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not (operador_ve_custo() and (
         operador_tem_permissao('estoque')
      or operador_tem_permissao('relatorios')
      or operador_tem_permissao('funcionarios'))) then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query
    select p.id, p.preco_custo
      from pecas p
     where p.preco_custo is not null
       and (p_pecas is null or p.id = any (p_pecas));
end;
$$;

revoke all on function custo_das_pecas(uuid[]) from public, anon;
grant execute on function custo_das_pecas(uuid[]) to authenticated;

drop function if exists custo_dos_servicos();
create function custo_dos_servicos()
returns table (id uuid, custo numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not (operador_ve_custo() and operador_ativo_com_loja()) then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query
    select s.id, s.custo from servicos s where s.custo is not null;
end;
$$;

revoke all on function custo_dos_servicos() from public, anon;
grant execute on function custo_dos_servicos() to authenticated;

insert into schema_versao (versao) values (119) on conflict do nothing;
