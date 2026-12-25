-- A 0108 como era antes da ponte: recusa todo desconto sem motivo.
-- reprova: 0.9.68 desconto-na-os-nova, desconto-em-item-novo, desconto-ao-editar, desconto-no-balcao
drop trigger trigger_desconto_0_motivo on ordens_servico_itens;
create or replace function ordens_servico_itens_exigir_motivo()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.desconto > 0 and new.desconto_motivo is null and auth.uid() is not null
     and not exists (
       select 1 from ordens_servico o
        where o.id = new.ordem_servico_id
          and o.status = 'faturada' and operador_e_admin_da_loja(o.loja_id)
     ) then
    raise exception 'Diga o motivo do desconto do item "%" (pelo menos 3 letras).', new.descricao
      using errcode = 'SKDES';
  end if;
  return new;
end;
$$;

comment on function ordens_servico_itens_exigir_motivo() is
  '#1323 (0108). Gatilho do item da OS: desconto dado por quem está logado precisa de motivo '
  '(SKDES), na OS, no orçamento e na venda de balcão. Não vale pra correção da OS faturada (o motivo é o dela).';

revoke all on function ordens_servico_itens_exigir_motivo() from public, anon, authenticated;

-- Depois do trigger_desconto_1_regra (0107): a ordem é a do nome.
drop trigger if exists trigger_desconto_2_motivo on ordens_servico_itens;
create trigger trigger_desconto_2_motivo
  before insert or update of quantidade, preco_unitario, desconto, desconto_motivo,
                             ordem_servico_id
  on ordens_servico_itens
  for each row
  execute function ordens_servico_itens_exigir_motivo();

