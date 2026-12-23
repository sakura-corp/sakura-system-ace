-- Sakura System — AutoCenter Edition
-- Migration 0108: desconto só com motivo (Leva 9 · onda 0 · 0.8, #1323)
--
-- versao-minima-do-programa: 0.9.69
--
-- POR QUE ESPERA OS COMPUTADORES. A versão antiga do programa não tem o campo
-- do motivo e não manda nada: com esta migration, todo desconto dado nela é
-- recusado e o balcão para. Por isso ela é separada da 0107 (que não atrapalha
-- ninguém e sobe antes). Se o campo sair em outra versão que não a 0.9.69,
-- trocar o número aqui e em src/schemas/versaoEsquema.ts.
--
-- NUMERAÇÃO. Provisória, sempre logo depois da 0107 (ver o cabeçalho de lá).
--
-- A REGRA. Item de OS ou de orçamento com desconto maior que zero, gravado por
-- alguém logado, precisa de motivo, por qualquer caminho: as funções da 0071 ou
-- o insert e o update direto pela API. Vale pra lançar e pra editar: corrigir um
-- item antigo que tem desconto sem motivo pede o motivo. Passar o item pra outra
-- ordem, ou transformar a venda de balcão em OS, também (senão a exceção do balcão
-- viraria atalho; o programa não faz nenhum dos dois).
--
-- O QUE FICA DE FORA, de propósito:
--   • OS já faturada, pelo gerente: a correção (0087/0099) é só dele e tem o
--     motivo dela no histórico; o gatilho da 0107 escreve isso no item;
--   • VENDA DE BALCÃO (e o orçamento de balcão): a tela dela ainda não tem o
--     campo, e a #1323 não inclui aquele arquivo. Quem deu o desconto fica
--     gravado; o motivo fica vazio. Quando a tela ganhar o campo, uma migration
--     nova tira esta exceção;
--   • quem não tem login (SQL Editor, dados de exemplo, chave de serviço);
--   • update que não mexe em quantidade, preço nem desconto (ligar a peça ao
--     cadastro, juntar peças).
--
-- Idempotente: seguro rodar de novo.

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
          and (o.tipo = 'venda_balcao'
               or (o.status = 'faturada' and operador_e_admin_da_loja(o.loja_id)))
     ) then
    raise exception 'Diga o motivo do desconto do item "%" (pelo menos 3 letras).', new.descricao
      using errcode = 'SKDES';
  end if;
  return new;
end;
$$;

comment on function ordens_servico_itens_exigir_motivo() is
  '#1323 (0108). Gatilho do item da OS: desconto dado por quem está logado precisa de motivo '
  '(SKDES). Não vale pra correção da OS faturada (o motivo é o dela) nem pra venda de balcão.';

revoke all on function ordens_servico_itens_exigir_motivo() from public, anon, authenticated;

-- Depois do trigger_desconto_1_regra (0107): a ordem é a do nome.
drop trigger if exists trigger_desconto_2_motivo on ordens_servico_itens;
create trigger trigger_desconto_2_motivo
  before insert or update of quantidade, preco_unitario, desconto, desconto_motivo,
                             ordem_servico_id
  on ordens_servico_itens
  for each row
  execute function ordens_servico_itens_exigir_motivo();

-- A venda de balcão não vira OS levando desconto sem motivo.
create or replace function ordens_servico_exigir_motivo_ao_virar_os()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_descricao text;
begin
  if old.tipo = 'venda_balcao' and new.tipo is distinct from old.tipo and auth.uid() is not null then
    select descricao into v_descricao
      from ordens_servico_itens
     where ordem_servico_id = new.id and desconto > 0 and desconto_motivo is null
     order by id
     limit 1;
    if found then
      raise exception 'Diga o motivo do desconto do item "%" (pelo menos 3 letras).', v_descricao
        using errcode = 'SKDES';
    end if;
  end if;
  return new;
end;
$$;

comment on function ordens_servico_exigir_motivo_ao_virar_os() is
  '#1323 (0108). Gatilho: a venda de balcão não vira OS com item de desconto sem motivo (SKDES).';

revoke all on function ordens_servico_exigir_motivo_ao_virar_os() from public, anon, authenticated;

drop trigger if exists trigger_desconto_motivo_ao_virar_os on ordens_servico;
create trigger trigger_desconto_motivo_ao_virar_os
  before update of tipo on ordens_servico
  for each row
  execute function ordens_servico_exigir_motivo_ao_virar_os();

insert into schema_versao (versao) values (108) on conflict do nothing;
