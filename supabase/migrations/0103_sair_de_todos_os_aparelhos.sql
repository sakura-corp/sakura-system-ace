-- Migration 0103: "Sair de todos os aparelhos" e senha trocada derrubam a sessão
-- (Leva 9 · onda 0 · 0.3, #1318; depende da 0102, #1317)
--
-- ⚠️ NÚMERO PROVISÓRIO: renumerar na hora do merge, decisão da dona (a fila da
-- Leva 8 vai primeiro).
--
-- O PROBLEMA. O login do Supabase é um "crachá" (o token) que vale por até
-- 1 hora e se renova sozinho. Trocar a senha ou sair num aparelho não apaga o
-- crachá que já está na mão dos outros aparelhos: o PC que ficou aberto no
-- balcão continuava lendo e gravando até o crachá vencer.
--
-- A TRAVA. Nova coluna `operadores.sessoes_validas_desde`. Toda função de
-- permissão (as 7 que as policies usam) passa a exigir que o crachá tenha sido
-- emitido A PARTIR dessa hora (o campo `iat` do token). Crachá mais velho:
-- a função diz "não", e a policy filtra a zero linhas / recusa a gravação, na
-- hora, em todo aparelho.
--
-- AS DUAS HORAS SÃO DO SERVIDOR. A data é gravada com `now()` do banco, e o
-- `iat` é escrito pelo servidor de login do Supabase. O relógio do celular ou
-- do PC não entra na conta (pior caso do Pronto quando).
--
-- A TOLERÂNCIA. O `iat` vem em segundos inteiros; a data tem microssegundos.
-- A regra é `to_timestamp(iat) >= sessoes_validas_desde`: um crachá emitido no
-- MESMO segundo da saída, antes da fração, é recusado (lado seguro). Ninguém
-- digita a senha de novo em menos de 1 segundo.
--
-- QUEM GRAVA A DATA (só por estas funções; pela API, ninguém — item 4):
--   • `sair_de_todos_os_aparelhos()`: o próprio operador; data = agora. O
--     programa chama e, em seguida, `signOut({ scope: 'global' })`, que apaga a
--     renovação dos outros aparelhos (sem isso, o crachá renovado nasceria
--     com `iat` novo e voltaria a valer).
--   • `encerrar_minhas_outras_sessoes()`: o próprio operador, depois de trocar
--     a senha; data = a hora do crachá DELE, então este aparelho continua e os
--     crachás mais velhos morrem. Nunca volta a data pra trás.
--   • `encerrar_sessoes_do_operador(id)`: só a função de serviço (Edge Function
--     `redefinir-senha-operador`, ação "redefinir"); data = agora.
--
-- O QUE FICA DE FORA (anotado no PR): a policy de leitura da PRÓPRIA linha de
-- `operadores` (`id = auth.uid()`, 0102) não passa por função de permissão:
-- um crachá velho ainda lê o próprio cadastro (nome, permissões), nada da loja.
--
-- Sem `versao-minima-do-programa`: o programa antigo não lê a coluna nova nem
-- chama as funções novas; com a migration aplicada, ele só deixa de ver dado
-- com crachá velho, que é a trava.
--
-- Idempotente: seguro rodar de novo.

-- ===================================================================
-- 1. A coluna
-- ===================================================================
alter table operadores add column if not exists sessoes_validas_desde timestamptz;

comment on column operadores.sessoes_validas_desde is
  'Leva 9 / 0.3 (0103, #1318). Crachá (token) emitido antes desta hora não vale em '
  'nenhuma função de permissão. Nulo = nunca saiu de todos. Hora do servidor (now()). '
  'Só muda pelas funções sair_de_todos_os_aparelhos, encerrar_minhas_outras_sessoes e '
  'encerrar_sessoes_do_operador.';

-- ===================================================================
-- 2. A conferência do crachá
-- ===================================================================
-- Verdadeiro se nunca houve "sair de todos" (data nula) ou se o crachá de quem
-- chama foi emitido a partir da data. Sem `iat` no crachá e com data gravada:
-- falso (na dúvida, recusa).
drop function if exists sessao_do_operador_vale(timestamptz);
create function sessao_do_operador_vale(p_desde timestamptz)
returns boolean
language sql
stable
set search_path = public
as $$
  select p_desde is null
      or coalesce(
           to_timestamp(nullif(auth.jwt() ->> 'iat', '')::double precision) >= p_desde,
           false
         );
$$;

comment on function sessao_do_operador_vale(timestamptz) is
  'Leva 9 / 0.3 (0103, #1318). Verdadeiro se a data é nula ou se o iat do crachá de quem '
  'chama é >= a data. Usada dentro das 7 funções de permissão.';

revoke all on function sessao_do_operador_vale(timestamptz) from public, anon, authenticated;

-- ===================================================================
-- 3. As 7 funções de permissão passam a conferir o crachá
-- ===================================================================
-- Cada corpo é o da última versão (0008, 0031, 0054, 0068, 0102), com uma
-- linha a mais: `sessao_do_operador_vale(<operador>.sessoes_validas_desde)`.

-- 0008
create or replace function operador_atual_e_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operadores
    where id = auth.uid()
      and admin = true
      and ativo = true
      and sessao_do_operador_vale(sessoes_validas_desde)
  );
$$;

-- 0102
create or replace function operador_tem_acesso_loja(p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
      from operador_lojas ol
      join operadores o on o.id = ol.operador_id
     where ol.operador_id = auth.uid()
       and ol.loja_id = p_loja_id
       and o.ativo = true
       and sessao_do_operador_vale(o.sessoes_validas_desde)
  );
$$;

comment on function operador_tem_acesso_loja(uuid) is
  'Leva 9 / 0.2 e 0.3 (0102, 0103). Verdadeiro se quem está logado é operador ATIVO, tem '
  'vínculo com a loja e o crachá não é anterior a sessoes_validas_desde.';

-- 0031
create or replace function operador_e_admin_da_loja(p_loja_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from operador_lojas ol
    join operadores o on o.id = ol.operador_id
    where ol.operador_id = auth.uid()
      and ol.loja_id = p_loja_id
      and o.admin = true
      and o.ativo = true
      and sessao_do_operador_vale(o.sessoes_validas_desde)
  );
$$;

-- 0031
create or replace function operador_atual_e_admin_de_alguma_loja()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from operador_lojas ol
    join operadores o on o.id = ol.operador_id
    where ol.operador_id = auth.uid()
      and o.admin = true
      and o.ativo = true
      and sessao_do_operador_vale(o.sessoes_validas_desde)
  );
$$;

-- 0054
create or replace function operador_tem_permissao(modulo text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from operadores
    where id = auth.uid()
      and ativo = true
      and sessao_do_operador_vale(sessoes_validas_desde)
      and (admin = true or modulo = any (permissoes))
  );
$$;

-- 0068
create or replace function operador_ativo_com_loja()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
      from operadores o
      join operador_lojas ol on ol.operador_id = o.id
     where o.id = auth.uid()
       and o.ativo = true
       and sessao_do_operador_vale(o.sessoes_validas_desde)
  );
$$;

-- 0102 (só o `chamador` ganha a linha: é o crachá de quem chama que importa)
create or replace function operador_administra(p_operador_alvo_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  with chamador as (
    select o.id, o.dono
      from operadores o
     where o.id = auth.uid() and o.admin = true and o.ativo = true
       and sessao_do_operador_vale(o.sessoes_validas_desde)
  ),
  alvo as (
    select t.id, t.admin, t.dono from operadores t where t.id = p_operador_alvo_id
  )
  select exists (select 1 from chamador)
     and exists (select 1 from alvo)
     -- ninguém administra a si mesmo (a própria linha tem policy à parte), nem o dono
     and p_operador_alvo_id <> auth.uid()
     and not (select a.dono from alvo a)
     -- o alvo tem loja (o órfão não é editado nem apagado por ninguém)
     and exists (select 1 from operador_lojas ol where ol.operador_id = p_operador_alvo_id)
     and (
       -- o dono alcança todos os outros
       (select c.dono from chamador c)
       -- os outros admins: só quem não é admin e tem TODAS as lojas entre as dele
       or (
         not (select a.admin from alvo a)
         and not exists (
           select 1 from operador_lojas la
            where la.operador_id = p_operador_alvo_id
              and la.loja_id not in (select ol.loja_id from operador_lojas ol where ol.operador_id = auth.uid())
         )
       )
     );
$$;

-- ===================================================================
-- 4. A data só muda pelas funções abaixo, nunca pela API
-- ===================================================================
-- Sem isto, um crachá roubado de admin que ainda vale (ou outro admin) poderia
-- zerar a data e ressuscitar os crachás velhos. O gatilho NÃO é security
-- definer de propósito: dentro das funções abaixo (security definer) o
-- `current_user` é o dono delas e passa; pela API ele é `authenticated`/`anon`.
create or replace function operadores_proteger_sessoes_validas_desde()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon')
     and new.sessoes_validas_desde is distinct from old.sessoes_validas_desde then
    raise exception 'A hora de "sair de todos os aparelhos" só muda pelo botão.'
      using errcode = 'insufficient_privilege',
            hint = 'sessoes_validas_desde';
  end if;
  return new;
end;
$$;

comment on function operadores_proteger_sessoes_validas_desde() is
  'Leva 9 / 0.3 (0103, #1318). Gatilho: pela API ninguém muda sessoes_validas_desde; só as '
  'funções sair_de_todos_os_aparelhos, encerrar_minhas_outras_sessoes e encerrar_sessoes_do_operador.';

drop trigger if exists trigger_operadores_2_proteger_sessoes_validas_desde on operadores;
create trigger trigger_operadores_2_proteger_sessoes_validas_desde
  before update of sessoes_validas_desde on operadores
  for each row
  execute function operadores_proteger_sessoes_validas_desde();

revoke all on function operadores_proteger_sessoes_validas_desde() from public, anon, authenticated;

-- ===================================================================
-- 5. Quem grava a data
-- ===================================================================

-- "Sair de todos os aparelhos": o próprio operador, data = agora (este
-- aparelho também sai; o programa chama signOut global logo depois).
drop function if exists sair_de_todos_os_aparelhos();
create function sair_de_todos_os_aparelhos()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Faça login para sair de todos os aparelhos.'
      using errcode = 'insufficient_privilege';
  end if;
  update operadores
     set sessoes_validas_desde = now()
   where id = auth.uid();
end;
$$;

comment on function sair_de_todos_os_aparelhos() is
  'Leva 9 / 0.3 (0103, #1318). O operador logado derruba todos os crachás dele, inclusive o '
  'deste aparelho (sessoes_validas_desde = now()).';

revoke all on function sair_de_todos_os_aparelhos() from public, anon;
grant execute on function sair_de_todos_os_aparelhos() to authenticated;

-- Depois de trocar a própria senha: derruba os crachás MAIS VELHOS que o deste
-- aparelho, que continua. Nunca volta a data pra trás (um crachá já recusado
-- não se ressuscita chamando isto).
drop function if exists encerrar_minhas_outras_sessoes();
create function encerrar_minhas_outras_sessoes()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_iat timestamptz := to_timestamp(nullif(auth.jwt() ->> 'iat', '')::double precision);
begin
  if auth.uid() is null or v_iat is null then
    raise exception 'Faça login para encerrar os outros aparelhos.'
      using errcode = 'insufficient_privilege';
  end if;
  update operadores
     set sessoes_validas_desde = greatest(coalesce(sessoes_validas_desde, v_iat), v_iat)
   where id = auth.uid();
end;
$$;

comment on function encerrar_minhas_outras_sessoes() is
  'Leva 9 / 0.3 (0103, #1318). Depois da troca da própria senha: sessoes_validas_desde = a '
  'hora do crachá de quem chama (nunca pra trás). Este aparelho continua; os mais velhos caem.';

revoke all on function encerrar_minhas_outras_sessoes() from public, anon;
grant execute on function encerrar_minhas_outras_sessoes() to authenticated;

-- Senha redefinida pelo admin: só a função de serviço (a Edge Function já
-- conferiu quem administra quem antes de chegar aqui).
drop function if exists encerrar_sessoes_do_operador(uuid);
create function encerrar_sessoes_do_operador(p_operador_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update operadores
     set sessoes_validas_desde = now()
   where id = p_operador_id;
end;
$$;

comment on function encerrar_sessoes_do_operador(uuid) is
  'Leva 9 / 0.3 (0103, #1318). Só service_role (Edge Function redefinir-senha-operador): '
  'derruba todos os crachás do operador (sessoes_validas_desde = now()).';

revoke all on function encerrar_sessoes_do_operador(uuid) from public, anon, authenticated;
grant execute on function encerrar_sessoes_do_operador(uuid) to service_role;

insert into schema_versao (versao) values (103) on conflict do nothing;
