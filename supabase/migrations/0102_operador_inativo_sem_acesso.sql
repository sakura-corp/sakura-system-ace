-- Migration 0102: operador inativo perde o acesso na hora (Leva 9 · onda 0 · 0.2, #1317)
--
-- ⚠️ NÚMERO PROVISÓRIO: renumerar na hora do merge, decisão da dona (a fila da
-- Leva 8 vai primeiro: 0099, 0100, 0101).
--
-- O problema. `operador_tem_permissao()` já exige `ativo = true` desde a 0054, e
-- as funções de admin também (0031). Mas `operador_tem_acesso_loja()` não: ela
-- só olha `operador_lojas`. Toda policy "da loja" que não passa por módulo
-- (notas_fiscais_arquivos e outras) continuava deixando um operador INATIVO ler
-- e gravar até o login dele vencer. Aqui `ativo = true` entra nessa função.
--
-- E o pior caso do item 0.2: o ÚLTIMO admin ativo não pode se inativar nem
-- deixar de ser admin (senão ninguém mais administra a empresa). A guarda é um
-- gatilho no banco, não um aviso da tela: a tela só mostra a frase.
--   • Só UPDATE (`ativo` true→false, `admin` true→false). DELETE não entra de
--     propósito: o programa não apaga operador, e os scripts de limpeza
--     precisam poder apagar tudo.
--   • Vale pra quem quer que atualize (tela, API ou SQL Editor).
--   • Duas pessoas se inativando ao mesmo tempo: o gatilho pega uma trava
--     (`pg_advisory_xact_lock`) pra o segundo ver o resultado do primeiro.
--
-- `operadores` e `operador_lojas` continuam legíveis por qualquer logado (a
-- policy é `auth.uid() is not null`, da 0031): o programa lê a PRÓPRIA linha
-- logo depois do login (src/lib/auth.ts, `buscarOperadorAtual`) e precisa
-- delas pra explicar o bloqueio. Fechar essas duas é decisão à parte.
--
-- Idempotente: seguro rodar de novo.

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
  );
$$;

comment on function operador_tem_acesso_loja(uuid) is
  'Leva 9 / 0.2 (0102). Verdadeiro se quem está logado é operador ATIVO e tem '
  'vínculo com a loja. Inativo = falso na hora, em toda policy que usa esta função.';

-- A guarda do último admin ativo.
create or replace function operadores_guardar_ultimo_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Só importa quando um admin ATIVO deixa de ser admin ou de estar ativo.
  if not (old.admin = true and old.ativo = true) then
    return new;
  end if;
  if new.admin = true and new.ativo = true then
    return new;
  end if;

  -- Serializa: duas inativações simultâneas não passam juntas.
  perform pg_advisory_xact_lock(hashtextextended('operadores.ultimo_admin', 0));

  if not exists (
    select 1 from operadores
     where admin = true and ativo = true and id <> old.id
  ) then
    raise exception 'Este é o último administrador ativo. Torne outra pessoa administradora antes de desativar ou rebaixar este operador.'
      using errcode = 'check_violation',
            hint = 'ultimo_admin_ativo';
  end if;
  return new;
end;
$$;

comment on function operadores_guardar_ultimo_admin() is
  'Leva 9 / 0.2 (0102). Gatilho: o último admin ativo não se inativa nem deixa de ser admin.';

drop trigger if exists trigger_operadores_guardar_ultimo_admin on operadores;
create trigger trigger_operadores_guardar_ultimo_admin
  before update of ativo, admin on operadores
  for each row
  execute function operadores_guardar_ultimo_admin();

-- Função de gatilho não é chamada por ninguém: sem EXECUTE pro público e pro anônimo.
revoke all on function operadores_guardar_ultimo_admin() from public, anon, authenticated;

insert into schema_versao (versao) values (102) on conflict do nothing;
