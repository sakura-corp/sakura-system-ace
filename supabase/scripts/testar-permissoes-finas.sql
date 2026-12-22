-- Sakura System — AutoCenter Edition
-- TESTE da migration 0105 (Leva 9 · onda 0 · 0.4, #1319): as 4 permissões
-- finas na coluna própria `permissoes_finas` (redesenho compatível de
-- 22/12/2026). NÃO é migration, e NUNCA deve ser rodado no Supabase de
-- verdade — grava e apaga dado de teste.
--
-- A promessa:
--   • depois da migration NINGUÉM perde módulo: a lista `permissoes` fica
--     exatamente como estava, menos as chaves finas, que saem dela;
--   • as chaves finas moram na coluna `permissoes_finas`: quem tem Ordens de
--     Serviço ganha `os_comercial`; quem não tem OS (vizinho) não ganha;
--   • "faturar e receber" (`os_faturar`) vai pra quem tem OS, Contas a
--     Receber OU Caixa (decisão da dona, 17/12: ninguém perde o receber);
--     quem só tem Clientes, Garantias, Estoque, Relações, Funcionários ou o
--     Início não ganha;
--   • quem vê custo hoje (OS, Caixa, Estoque, Relações, Funcionários) ganha
--     `ver_custo`; quem só tem Clientes ou Garantias não ganha;
--   • ninguém ganha `so_consulta` pelo backfill; administrador não é tocado;
--   • quem JÁ tinha chave fina na lista (banco de teste rodou a 0105 velha;
--     a 0.9.67 pode ter salvo caixinha na lista) migra pra coluna sem
--     duplicar e sem perder — inclusive `so_consulta`, que preservar não é
--     dar;
--   • `operador_tem_permissao` enxerga o módulo pela lista e a chave fina
--     pela coluna;
--   • rodar de novo não muda nada nas duas colunas (idempotente);
--   • CONVIVÊNCIA: salvar pelo programa velho (reescreve `permissoes` só com
--     módulos) não apaga as finas da coluna, e a permissão continua valendo;
--     desmarcar pelo programa novo (mexe em `permissoes_finas`) derruba a
--     permissão;
--   • operador criado depois da migration nasce com as duas listas vazias.
--
-- A migration roda aqui duas vezes, pelo arquivo de verdade (\ir), com os
-- operadores já criados: a instalação inicial rodou em banco vazio. A
-- segunda rodada vem ANTES da simulação de desmarcar de propósito: rodar a
-- migration depois de desmarcar à mão ressuscitaria a chave derivada de
-- módulo (o aviso está no cabeçalho da migration), e não é isso que este
-- teste promete.
--
-- Como rodar: `npm run test:sql -- testar-permissoes-finas`. Terminou
-- imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

do $$
declare
  o_os     uuid := '10500000-0000-0000-0000-000000000001';  -- só OS
  o_caixa  uuid := '10500000-0000-0000-0000-000000000002';  -- só Caixa
  o_estq   uuid := '10500000-0000-0000-0000-000000000003';  -- só Estoque
  o_rel    uuid := '10500000-0000-0000-0000-000000000004';  -- só Relações
  o_func   uuid := '10500000-0000-0000-0000-000000000005';  -- só Funcionários
  o_cli    uuid := '10500000-0000-0000-0000-000000000006';  -- só Clientes e Garantias
  o_painel uuid := '10500000-0000-0000-0000-000000000007';  -- só o Início
  o_admin  uuid := '10500000-0000-0000-0000-000000000008';  -- admin
  o_ja     uuid := '10500000-0000-0000-0000-000000000009';  -- OS e já tem chaves na lista
  o_receb  uuid := '10500000-0000-0000-0000-00000000000a';  -- só Contas a Receber
begin
  insert into auth.users (id) values (o_os),(o_caixa),(o_estq),(o_rel),(o_func),(o_cli),(o_painel),(o_admin),(o_ja),(o_receb)
    on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_os,     't105_os',     'Só OS',          false, array['painel','ordens_servico'], true),
    (o_caixa,  't105_caixa',  'Só Caixa',       false, array['painel','caixa'], true),
    (o_estq,   't105_estq',   'Só Estoque',     false, array['painel','estoque'], true),
    (o_rel,    't105_rel',    'Só Relações',    false, array['painel','relatorios'], true),
    (o_func,   't105_func',   'Só Funcionários',false, array['painel','funcionarios'], true),
    (o_cli,    't105_cli',    'Clientes',       false, array['painel','clientes','garantias'], true),
    (o_painel, 't105_painel', 'Só o Início',    false, array['painel'], true),
    (o_admin,  't105_admin',  'Admin',          true,  array['painel'], true),
    -- já tinha chaves finas na lista (0105 velha / caixinha da 0.9.67),
    -- inclusive a que restringe: têm que migrar pra coluna, sem duplicar
    (o_ja,     't105_ja',     'Já tem',         false, array['ordens_servico','os_faturar','ver_custo','so_consulta'], true),
    (o_receb,  't105_receb',  'Só Contas a Receber', false, array['painel','contas_receber'], true);
end;
$$;

create temp table antes as select id, permissoes from operadores where usuario like 't105\_%';

\ir ../migrations/0105_permissoes_finas_backfill.sql

do $$
declare
  r record;
  quantos int;
  finas text[] := array['os_comercial','os_faturar','ver_custo','so_consulta'];
begin
  -- 1. ninguém perde nem ganha módulo: a lista fica igual, menos as finas
  for r in select a.id, a.permissoes as antes, o.permissoes as depois, o.usuario
             from antes a join operadores o on o.id = a.id loop
    if r.depois is distinct from array(
         select k from unnest(r.antes) as k where not (k = any (finas))
       ) then
      raise exception 'FALHOU (A1): a lista de módulos de % mudou além de sair as finas: antes %, depois %', r.usuario, r.antes, r.depois;
    end if;
  end loop;

  -- 1b. chave fina nenhuma sobra na lista: a fonte única é a coluna
  if exists (select 1 from operadores where usuario like 't105\_%' and permissoes && finas) then
    raise exception 'FALHOU (A2): sobrou chave fina na lista permissoes';
  end if;

  -- 2. OS ganha os_comercial e os_faturar na coluna; quem não tem OS não
  --    ganha o comercial
  if not exists (select 1 from operadores where usuario = 't105_os' and permissoes_finas @> array['os_faturar','os_comercial']) then
    raise exception 'FALHOU (B1): quem tem OS devia ganhar os_faturar e os_comercial na coluna';
  end if;
  select count(*) into quantos from operadores
   where usuario like 't105\_%' and usuario not in ('t105_os','t105_ja')
     and 'os_comercial' = any (permissoes_finas);
  if quantos <> 0 then raise exception 'FALHOU (B2): % operador(es) sem OS ganharam os_comercial', quantos; end if;

  -- 2b. faturar e receber: OS, Contas a Receber e Caixa ganham; os outros não
  select count(*) into quantos from operadores
   where usuario in ('t105_os','t105_caixa','t105_receb','t105_ja') and 'os_faturar' = any (permissoes_finas);
  if quantos <> 4 then raise exception 'FALHOU (B3): esperados 4 operadores com os_faturar (OS, Caixa, Contas a Receber, já tinha), achei %', quantos; end if;
  select count(*) into quantos from operadores
   where usuario in ('t105_estq','t105_rel','t105_func','t105_cli','t105_painel','t105_admin')
     and 'os_faturar' = any (permissoes_finas);
  if quantos <> 0 then raise exception 'FALHOU (B4): % operador(es) sem OS/Caixa/Contas a Receber ganharam os_faturar', quantos; end if;
  -- ninguém perde a capacidade de receber: quem tinha a porta (módulo) antes tem a chave agora
  for r in select a.id, o.usuario, o.permissoes_finas as depois
             from antes a join operadores o on o.id = a.id
            where a.permissoes && array['ordens_servico','contas_receber','caixa'] and o.admin = false loop
    if not ('os_faturar' = any (r.depois)) then
      raise exception 'FALHOU (B5): % tinha porta de receber e ficou sem a chave os_faturar', r.usuario;
    end if;
  end loop;

  -- 3. ver_custo: quem vê custo hoje ganha; quem não vê, não
  select count(*) into quantos from operadores
   where usuario in ('t105_os','t105_caixa','t105_estq','t105_rel','t105_func')
     and 'ver_custo' = any (permissoes_finas);
  if quantos <> 5 then raise exception 'FALHOU (C1): esperados 5 operadores com ver_custo, achei %', quantos; end if;
  select count(*) into quantos from operadores
   where usuario in ('t105_cli','t105_painel','t105_admin','t105_receb') and 'ver_custo' = any (permissoes_finas);
  if quantos <> 0 then raise exception 'FALHOU (C2): % operador(es) que não veem custo ganharam ver_custo', quantos; end if;

  -- 4. ninguém ganha so_consulta pelo backfill (só quem já tinha, na coluna);
  --    admin intocado nas duas colunas
  select count(*) into quantos from operadores
   where usuario like 't105\_%' and usuario <> 't105_ja' and 'so_consulta' = any (permissoes_finas);
  if quantos <> 0 then raise exception 'FALHOU (D1): % operador(es) ganharam so_consulta pelo backfill', quantos; end if;
  if (select permissoes from operadores where usuario = 't105_admin') <> array['painel']
     or (select permissoes_finas from operadores where usuario = 't105_admin') <> '{}' then
    raise exception 'FALHOU (D2): o admin foi alterado';
  end if;

  -- 5. quem já tinha as chaves na lista migra pra coluna, sem duplicar, e
  --    ganha a que faltava pelo backfill
  if (select cardinality(permissoes_finas) from operadores where usuario = 't105_ja')
     <> (select count(distinct k) from operadores o, unnest(o.permissoes_finas) k where o.usuario = 't105_ja') then
    raise exception 'FALHOU (E1): chave duplicada na coluna de quem já tinha';
  end if;
  if not exists (select 1 from operadores where usuario = 't105_ja'
                   and permissoes_finas @> array['os_comercial','os_faturar','ver_custo','so_consulta']) then
    raise exception 'FALHOU (E2): quem já tinha chaves na lista devia ficar com as 4 na coluna (3 migradas + os_comercial do backfill)';
  end if;
  if (select permissoes from operadores where usuario = 't105_ja') <> array['ordens_servico'] then
    raise exception 'FALHOU (E3): a lista de quem já tinha devia ficar só com o módulo';
  end if;

  -- 6. operador_tem_permissao enxerga o módulo pela lista e a fina pela coluna
  perform set_config('request.jwt.claim.sub', '10500000-0000-0000-0000-000000000001', true);
  if not (select operador_tem_permissao('ordens_servico')) then raise exception 'FALHOU (F1): perdeu o módulo OS'; end if;
  if not (select operador_tem_permissao('os_faturar')) then raise exception 'FALHOU (F2): operador_tem_permissao não enxerga a chave fina na coluna'; end if;
  if not (select operador_tem_permissao('os_comercial')) then raise exception 'FALHOU (F3): operador_tem_permissao não enxerga os_comercial na coluna'; end if;
  if (select operador_tem_permissao('so_consulta')) then raise exception 'FALHOU (F4): operador_tem_permissao deu so_consulta a quem não tem'; end if;
  if (select operador_tem_permissao('caixa')) then raise exception 'FALHOU (F5): operador_tem_permissao deu módulo que o operador não tem'; end if;
  -- quem já tinha so_consulta na lista continua com ela, agora pela coluna
  perform set_config('request.jwt.claim.sub', '10500000-0000-0000-0000-000000000009', true);
  if not (select operador_tem_permissao('so_consulta')) then raise exception 'FALHOU (F6): quem já tinha so_consulta perdeu a chave na migração pra coluna'; end if;
end;
$$;

-- 7. idempotente: de novo, nada muda em nenhuma das duas colunas
create temp table depois_1 as
  select id, permissoes, permissoes_finas from operadores where usuario like 't105\_%';
\ir ../migrations/0105_permissoes_finas_backfill.sql

do $$
begin
  if exists (
    select 1 from depois_1 d join operadores o on o.id = d.id
     where o.permissoes is distinct from d.permissoes
        or o.permissoes_finas is distinct from d.permissoes_finas
  ) then
    raise exception 'FALHOU (G1): rodar a migration de novo mudou alguém';
  end if;
end;
$$;

-- 8. CONVIVÊNCIA com o programa velho e com o novo
do $$
begin
  -- 8a. salvar pelo programa velho (até a 0.9.66): o formulário reescreve a
  -- lista só com as caixinhas de módulo que ele conhece — aqui até ganha um
  -- módulo novo — e não toca na coluna que ele nem enxerga
  update operadores
     set permissoes = array['painel','ordens_servico','clientes']
   where usuario = 't105_os';

  if not exists (select 1 from operadores where usuario = 't105_os'
                   and permissoes_finas @> array['os_comercial','os_faturar','ver_custo']) then
    raise exception 'FALHOU (H1): salvar pelo programa velho apagou permissão fina da coluna';
  end if;
  perform set_config('request.jwt.claim.sub', '10500000-0000-0000-0000-000000000001', true);
  if not (select operador_tem_permissao('os_faturar')) then
    raise exception 'FALHOU (H2): depois do salvar do programa velho, os_faturar deixou de valer';
  end if;
  if not (select operador_tem_permissao('clientes')) then
    raise exception 'FALHOU (H3): o módulo que o programa velho salvou não valeu';
  end if;

  -- 8b. desmarcar pelo programa novo: mexe na coluna, e a permissão cai —
  -- sem tirar as outras chaves nem os módulos
  update operadores
     set permissoes_finas = array_remove(permissoes_finas, 'os_faturar')
   where usuario = 't105_os';

  if (select operador_tem_permissao('os_faturar')) then
    raise exception 'FALHOU (H4): desmarcar na coluna não derrubou os_faturar';
  end if;
  if not (select operador_tem_permissao('os_comercial')) then
    raise exception 'FALHOU (H5): desmarcar uma chave derrubou outra';
  end if;
  if not (select operador_tem_permissao('ordens_servico')) then
    raise exception 'FALHOU (H6): desmarcar a chave fina derrubou o módulo';
  end if;
end;
$$;

do $$
begin
  -- 9. operador criado DEPOIS nasce com as duas listas vazias
  insert into auth.users (id) values ('10500000-0000-0000-0000-0000000000ff') on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, ativo)
    values ('10500000-0000-0000-0000-0000000000ff', 't105_novo', 'Novo', false, true);
  if (select permissoes from operadores where usuario = 't105_novo') <> '{}'
     or (select permissoes_finas from operadores where usuario = 't105_novo') <> '{}' then
    raise exception 'FALHOU (I1): operador novo nasceu com permissão';
  end if;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
