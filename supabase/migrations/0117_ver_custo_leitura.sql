-- Sakura System — AutoCenter Edition
-- Migration 0117: o custo dos itens da OS por função, pra quem tem "Ver custo e
-- lucro" (Leva 9 · onda 0 · 0.12, #1327). Parte 1 de 2: SÓ ACRESCENTA.
--
-- classe: expandir
-- compativel-com: 0.9.68
-- degradacao-no-anterior: nenhuma: funções novas
-- contrato-do-anterior: desconto-ao-editar
--
-- NUMERAÇÃO. Vem depois da 0116; confirmar o número na hora do merge. A 0118 (a tranca) anda
-- sempre depois desta.
--
-- O QUE FAZ. Nada muda pra quem usa a versão 0.9.69 com a permissão: nenhuma
-- coluna, função ou janela existente é alterada.
--   1. `operador_ve_custo()`: "Ver custo e lucro", OU Relações, OU Funcionários
--      (os relatórios e a comissão são feitos de custo), OU administrador.
--   2. `custo_dos_itens(ordens)`: o custo de cada item, só pra quem vê custo.
--   3. `limpar_custo_do_item(item)`: apagar o custo de propósito. Depois da
--      0118, mandar o custo vazio quer dizer "não mexa" (quem não vê não apaga),
--      então apagar precisa de um pedido próprio.
--   4. Quem NÃO vê o custo e cadastra a peça avulsa como peça nova não tem como
--      copiar o custo pro cadastro (a tela não mostra). O banco copia, senão o
--      custo sumiria do lucro.
--
-- Idempotente: seguro rodar de novo.

create or replace function operador_ve_custo()
returns boolean
language sql
stable
set search_path = public
as $$
  select operador_tem_permissao('ver_custo')
      or operador_tem_permissao('relatorios')
      or operador_tem_permissao('funcionarios')
$$;

revoke all on function operador_ve_custo() from public, anon;
grant execute on function operador_ve_custo() to authenticated;

drop function if exists custo_dos_itens(uuid[]);
create function custo_dos_itens(p_ordens uuid[])
returns table (item_id uuid, custo_unitario numeric)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not operador_ve_custo() then
    raise exception 'O custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  return query
    select i.id, i.custo_unitario
      from ordens_servico o
      join ordens_servico_itens i on i.ordem_servico_id = o.id
     where o.id = any (p_ordens)
       and operador_tem_acesso_loja(o.loja_id)
       and i.custo_unitario is not null;
end;
$$;

revoke all on function custo_dos_itens(uuid[]) from public, anon;
grant execute on function custo_dos_itens(uuid[]) to authenticated;

drop function if exists limpar_custo_do_item(uuid);
create function limpar_custo_do_item(p_item uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (operador_ve_custo() and operador_tem_permissao('ordens_servico')) then
    raise exception 'Apagar o custo é só de quem tem "Ver custo e lucro".' using errcode = '42501';
  end if;
  -- A mesma regra da edição do item: só OS das minhas lojas, e nunca faturada.
  update ordens_servico_itens i
     set custo_unitario = null
    from ordens_servico o
   where i.id = p_item and o.id = i.ordem_servico_id
     and o.status <> 'faturada' and operador_tem_acesso_loja(o.loja_id);
end;
$$;

revoke all on function limpar_custo_do_item(uuid) from public, anon;
grant execute on function limpar_custo_do_item(uuid) to authenticated;

-- A peça avulsa que acabou de ganhar cadastro (criado há menos de um dia e sem
-- custo), ligada por quem não vê custo: o custo do item vai pro cadastro.
create or replace function ordens_servico_itens_custo_no_cadastro()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not operador_ve_custo() and new.custo_unitario > 0 then
    update pecas set preco_custo = new.custo_unitario
     where id = new.peca_id and coalesce(preco_custo, 0) = 0
       and criado_em > now() - interval '1 day';
  end if;
  return null;
end;
$$;

revoke all on function ordens_servico_itens_custo_no_cadastro() from public, anon, authenticated;

drop trigger if exists trigger_custo_no_cadastro on ordens_servico_itens;
create trigger trigger_custo_no_cadastro
  after update of peca_id on ordens_servico_itens
  for each row when (old.peca_id is null and new.peca_id is not null)
  execute function ordens_servico_itens_custo_no_cadastro();

insert into schema_versao (versao) values (117) on conflict do nothing;
