-- Sakura System — AutoCenter Edition
-- TESTE da migration 0104 (Leva 9 · onda 0 · 0.4, #1319): o backfill das 4
-- permissões finas. NÃO é migration, e NUNCA deve ser rodado no Supabase de
-- verdade — grava e apaga dado de teste.
--
-- A promessa:
--   • depois da migration NINGUÉM perde nada: quem tinha módulo continua com
--     todos os módulos que tinha (e `operador_tem_permissao` dá o mesmo);
--   • quem tem Ordens de Serviço ganha `os_comercial`; quem não tem OS (vizinho)
--     não ganha;
--   • "faturar e receber" (`os_faturar`) vai pra quem tem OS, Contas a Receber
--     OU Caixa (decisão da dona, 17/12: ninguém perde o receber); quem só tem
--     Clientes, Garantias, Estoque, Relações, Funcionários ou o Início não ganha;
--   • quem vê custo hoje (OS, Caixa, Estoque, Relações, Funcionários) ganha
--     `ver_custo`; quem só tem Clientes ou Garantias não ganha;
--   • ninguém ganha `so_consulta`; administrador não é tocado;
--   • rodar de novo não muda nada (idempotente) e não duplica a chave;
--   • operador criado depois da migration nasce sem as chaves.
--
-- A migration roda aqui duas vezes, pelo arquivo de verdade (\ir), com os
-- operadores já criados: a instalação inicial rodou em banco vazio.
--
-- Como rodar: `npm run test:sql -- testar-permissoes-finas`. Terminou
-- imprimindo "TODAS AS CHECAGENS PASSARAM", passou.

do $$
declare
  o_os     uuid := '10400000-0000-0000-0000-000000000001';  -- só OS
  o_caixa  uuid := '10400000-0000-0000-0000-000000000002';  -- só Caixa
  o_estq   uuid := '10400000-0000-0000-0000-000000000003';  -- só Estoque
  o_rel    uuid := '10400000-0000-0000-0000-000000000004';  -- só Relações
  o_func   uuid := '10400000-0000-0000-0000-000000000005';  -- só Funcionários
  o_cli    uuid := '10400000-0000-0000-0000-000000000006';  -- só Clientes e Garantias
  o_painel uuid := '10400000-0000-0000-0000-000000000007';  -- só o Início
  o_admin  uuid := '10400000-0000-0000-0000-000000000008';  -- admin
  o_ja     uuid := '10400000-0000-0000-0000-000000000009';  -- OS e já tem as chaves
  o_receb  uuid := '10400000-0000-0000-0000-00000000000a';  -- só Contas a Receber
begin
  insert into auth.users (id) values (o_os),(o_caixa),(o_estq),(o_rel),(o_func),(o_cli),(o_painel),(o_admin),(o_ja),(o_receb)
    on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, permissoes, ativo) values
    (o_os,     't104_os',     'Só OS',          false, array['painel','ordens_servico'], true),
    (o_caixa,  't104_caixa',  'Só Caixa',       false, array['painel','caixa'], true),
    (o_estq,   't104_estq',   'Só Estoque',     false, array['painel','estoque'], true),
    (o_rel,    't104_rel',    'Só Relações',    false, array['painel','relatorios'], true),
    (o_func,   't104_func',   'Só Funcionários',false, array['painel','funcionarios'], true),
    (o_cli,    't104_cli',    'Clientes',       false, array['painel','clientes','garantias'], true),
    (o_painel, 't104_painel', 'Só o Início',    false, array['painel'], true),
    (o_admin,  't104_admin',  'Admin',          true,  array['painel'], true),
    (o_ja,     't104_ja',     'Já tem',         false, array['ordens_servico','os_faturar','ver_custo'], true),
    (o_receb,  't104_receb',  'Só Contas a Receber', false, array['painel','contas_receber'], true);
end;
$$;

create temp table antes as select id, permissoes from operadores where usuario like 't104\_%';

\ir ../migrations/0104_permissoes_finas_backfill.sql

do $$
declare
  r record;
  quantos int;
begin
  -- 1. ninguém perde módulo
  for r in select a.id, a.permissoes as antes, o.permissoes as depois
             from antes a join operadores o on o.id = a.id loop
    if not (r.depois @> r.antes) then
      raise exception 'FALHOU (A1): o operador % perdeu permissão: antes %, depois %', r.id, r.antes, r.depois;
    end if;
  end loop;

  -- 2. OS ganha os_comercial e os_faturar; quem não tem OS não ganha o comercial
  if not exists (select 1 from operadores where usuario = 't104_os' and permissoes @> array['os_faturar','os_comercial']) then
    raise exception 'FALHOU (B1): quem tem OS devia ganhar os_faturar e os_comercial';
  end if;
  select count(*) into quantos from operadores
   where usuario like 't104\_%' and usuario not in ('t104_os','t104_ja')
     and 'os_comercial' = any (permissoes);
  if quantos <> 0 then raise exception 'FALHOU (B2): % operador(es) sem OS ganharam os_comercial', quantos; end if;

  -- 2b. faturar e receber: OS, Contas a Receber e Caixa ganham; os outros não
  select count(*) into quantos from operadores
   where usuario in ('t104_os','t104_caixa','t104_receb','t104_ja') and 'os_faturar' = any (permissoes);
  if quantos <> 4 then raise exception 'FALHOU (B3): esperados 4 operadores com os_faturar (OS, Caixa, Contas a Receber, já tinha), achei %', quantos; end if;
  select count(*) into quantos from operadores
   where usuario in ('t104_estq','t104_rel','t104_func','t104_cli','t104_painel','t104_admin')
     and 'os_faturar' = any (permissoes);
  if quantos <> 0 then raise exception 'FALHOU (B4): % operador(es) sem OS/Caixa/Contas a Receber ganharam os_faturar', quantos; end if;
  -- ninguém perde a capacidade de receber: quem tinha a porta (módulo) antes tem a chave agora
  for r in select a.id, o.usuario, o.permissoes as depois
             from antes a join operadores o on o.id = a.id
            where a.permissoes && array['ordens_servico','contas_receber','caixa'] and o.admin = false loop
    if not ('os_faturar' = any (r.depois)) then
      raise exception 'FALHOU (B5): % tinha porta de receber e ficou sem a chave os_faturar', r.usuario;
    end if;
  end loop;

  -- 3. ver_custo: quem vê custo hoje ganha; quem não vê, não
  select count(*) into quantos from operadores
   where usuario in ('t104_os','t104_caixa','t104_estq','t104_rel','t104_func')
     and 'ver_custo' = any (permissoes);
  if quantos <> 5 then raise exception 'FALHOU (C1): esperados 5 operadores com ver_custo, achei %', quantos; end if;
  select count(*) into quantos from operadores
   where usuario in ('t104_cli','t104_painel','t104_admin','t104_receb') and 'ver_custo' = any (permissoes);
  if quantos <> 0 then raise exception 'FALHOU (C2): % operador(es) que não veem custo ganharam ver_custo', quantos; end if;

  -- 4. ninguém ganha so_consulta; admin intocado
  if exists (select 1 from operadores where usuario like 't104\_%' and 'so_consulta' = any (permissoes)) then
    raise exception 'FALHOU (D1): alguém ganhou so_consulta';
  end if;
  if (select permissoes from operadores where usuario = 't104_admin') <> array['painel'] then
    raise exception 'FALHOU (D2): o admin foi alterado';
  end if;

  -- 5. quem já tinha as chaves não duplica
  if (select cardinality(permissoes) from operadores where usuario = 't104_ja')
     <> (select count(distinct k) from operadores o, unnest(o.permissoes) k where o.usuario = 't104_ja') then
    raise exception 'FALHOU (E1): chave duplicada em quem já tinha';
  end if;
  if not exists (select 1 from operadores where usuario = 't104_ja' and permissoes @> array['os_comercial']) then
    raise exception 'FALHOU (E2): quem já tinha parte das chaves devia ganhar a que faltava';
  end if;

  -- 6. o módulo continua valendo: operador_tem_permissao dá o mesmo de antes
  perform set_config('request.jwt.claim.sub', '10400000-0000-0000-0000-000000000001', true);
  if not (select operador_tem_permissao('ordens_servico')) then raise exception 'FALHOU (F1): perdeu o módulo OS'; end if;
  if not (select operador_tem_permissao('os_faturar')) then raise exception 'FALHOU (F2): operador_tem_permissao não enxerga a chave nova'; end if;
  if (select operador_tem_permissao('so_consulta')) then raise exception 'FALHOU (F3): operador_tem_permissao deu so_consulta a quem não tem'; end if;
end;
$$;

-- 7. idempotente: de novo, nada muda
create temp table depois_1 as select id, permissoes from operadores where usuario like 't104\_%';
\ir ../migrations/0104_permissoes_finas_backfill.sql

do $$
begin
  if exists (
    select 1 from depois_1 d join operadores o on o.id = d.id where o.permissoes is distinct from d.permissoes
  ) then
    raise exception 'FALHOU (G1): rodar a migration de novo mudou alguém';
  end if;

  -- 8. operador criado DEPOIS nasce sem as chaves
  insert into auth.users (id) values ('10400000-0000-0000-0000-0000000000ff') on conflict do nothing;
  insert into operadores (id, usuario, nome, admin, ativo)
    values ('10400000-0000-0000-0000-0000000000ff', 't104_novo', 'Novo', false, true);
  if (select permissoes from operadores where usuario = 't104_novo') <> '{}' then
    raise exception 'FALHOU (H1): operador novo nasceu com permissões';
  end if;

  raise notice 'TODAS AS CHECAGENS PASSARAM';
end;
$$;
