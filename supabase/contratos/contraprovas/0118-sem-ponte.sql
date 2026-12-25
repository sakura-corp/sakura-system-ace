-- A 0118 como era: custo_das_ordens dá erro pra quem não vê o custo.
-- reprova: 0.9.68 custo-das-ordens-sem-erro, custo-da-avulsa-vai-pro-cadastro
-- reprova: 0.9.69 custo-das-ordens-sem-erro, custo-da-avulsa-vai-pro-cadastro
create or replace function custo_das_ordens(p_ordens uuid[])
returns table (ordem_servico_id uuid, custo double precision, custo_completo boolean)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not (
    operador_ve_custo() and (
         (select operador_tem_permissao('caixa'))
      or (select operador_tem_permissao('relatorios'))
      or (select operador_tem_permissao('ordens_servico'))
      or (select operador_tem_permissao('estoque'))
      or (select operador_tem_permissao('funcionarios'))
    )
  ) then
    raise exception 'O custo das ordens é só de quem tem "Ver custo e lucro".'
      using errcode = '42501';
  end if;

  return query
    select o.id,
           -- double precision de propósito (ver a 0073).
           coalesce(sum(
             i.quantidade::double precision *
             (case
               when i.tipo = 'servico' then coalesce(s.custo, 0)
               when i.peca_id is null  then coalesce(c.custo_unitario, 0)
               else coalesce(p.preco_custo, 0)
             end)::double precision
           ), 0),
           coalesce(bool_and(not (i.tipo = 'peca' and i.peca_id is null and c.custo_unitario is null)), true)
      from ordens_servico o
      left join ordens_servico_itens i on i.ordem_servico_id = o.id
      left join ordens_servico_itens_custos c on c.item_id = i.id
      left join servicos s on i.tipo = 'servico' and s.id = i.servico_id
      left join pecas p    on i.tipo <> 'servico' and p.id = i.peca_id
     where o.id = any (p_ordens)
       and operador_tem_acesso_loja(o.loja_id)
     group by o.id;
end;
$$;
