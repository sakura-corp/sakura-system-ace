import { useEffect, useState, type FormEvent } from "react";
import { Aviso, AvisoDeErro } from "@/components/Aviso";
import { Botao } from "@/components/Botao";
import { buscarPassosAtivacao, contarPecasSemDadosFiscais, salvarPassoAtivacao } from "@/lib/ativacaoFiscal";
import { buscarConfiguracaoFiscal, lojaTemTokenFocusNfe } from "@/lib/configuracoes";
import { diaBrasileiro, diaLocal } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import {
  LIMITE_OBSERVACAO,
  RESPONSAVEIS_PASSO,
  ROTULO_RESPONSAVEL,
  ROTULO_SITUACAO,
  SITUACOES_PASSO,
  avisosAutomaticos,
  resumirAtivacao,
  validarPassoAtivacao,
  type PassoAtivacao,
} from "@/schemas/ativacaoFiscal";
import { AvisoDeSalvo } from "./pecas";

interface AtivacaoFiscalSectionProps {
  lojaId: string;
}

interface DadosDaTela {
  lojaId: string;
  passos: PassoAtivacao[];
  /** `null` quando não deu pra conferir (rede, banco): aí a caixa de avisos não afirma nada. */
  avisos: string[] | null;
}

const AVISO_SEGREDO = "Não escreva senha, token nem CSC aqui.";

/**
 * A lista dos passos pra loja passar a emitir nota (#376). Só informa: nada
 * aqui trava cadastro, OS, caixa nem emissão. Carrega a própria loja: quem usa
 * põe `key={lojaId}`; a resposta atrasada de outra loja é descartada.
 *
 * Cada linha guarda o próprio rascunho em estado simples e valida com
 * `validarPassoAtivacao`: são 13 linhas pequenas e independentes, cada uma com
 * o seu "Salvar", e um react-hook-form por linha só somaria peso.
 */
export function AtivacaoFiscalSection({ lojaId }: AtivacaoFiscalSectionProps) {
  const [dados, setDados] = useState<DadosDaTela | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let cancelado = false;
    setErro(null);
    (async () => {
      const [passos, fiscal, token, pecas] = await Promise.all([
        buscarPassosAtivacao(lojaId),
        buscarConfiguracaoFiscal(lojaId).then(
          (v) => ({ ok: true as const, v }),
          () => ({ ok: false as const }),
        ),
        // Limite conhecido: `lojaTemTokenFocusNfe` não dá erro, responde
        // "não" quando a pergunta falha. Aí o aviso do token pode aparecer
        // sem ser verdade; é só um aviso, e some quando a pergunta volta.
        lojaTemTokenFocusNfe(lojaId).then(
          (v) => ({ ok: true as const, v }),
          () => ({ ok: false as const }),
        ),
        contarPecasSemDadosFiscais().then(
          (v) => ({ ok: true as const, v }),
          () => ({ ok: false as const }),
        ),
      ]);
      const avisos =
        fiscal.ok && token.ok && pecas.ok
          ? avisosAutomaticos({ fiscal: fiscal.v, temToken: token.v, pecasIncompletas: pecas.v })
          : null;
      if (!cancelado) setDados({ lojaId, passos, avisos });
    })().catch((err) => {
      if (cancelado) return;
      console.error("Erro ao carregar a ativação fiscal:", err);
      setErro(mensagemDeErro(err));
    });
    return () => {
      cancelado = true;
    };
  }, [lojaId, versao]);

  async function salvar(chave: string, entrada: unknown): Promise<string | null> {
    setSalvo(false);
    const r = validarPassoAtivacao(entrada);
    if (!r.success) return r.error.issues[0]?.message ?? "Confira os campos.";
    try {
      await salvarPassoAtivacao(lojaId, chave, r.data);
    } catch (err) {
      console.error("Erro ao salvar o passo da ativação fiscal:", err);
      // O erro volta pra própria linha: o topo da seção pode estar fora da
      // tela quando a pessoa salva um passo lá de baixo.
      return mensagemDeErro(err);
    }
    setErro(null);
    setSalvo(true);
    setVersao((v) => v + 1);
    return null;
  }

  const daLoja = dados && dados.lojaId === lojaId ? dados : null;

  return (
    <>
      <p className="text-rotulo text-texto-2">
        Os passos pra esta loja passar a emitir nota fiscal, com quem cuida de cada um. É só um guia:
        nenhum passo pendente trava o uso do sistema nem a emissão.
      </p>
      <p className="mt-1 text-rotulo text-texto-2">{AVISO_SEGREDO}</p>

      {erro && <AvisoDeErro className="mt-4">{erro}</AvisoDeErro>}
      {!daLoja && !erro && <p className="mt-4 text-corpo text-texto-2">Carregando...</p>}

      {daLoja && <Conteudo dados={daLoja} salvo={salvo} onSalvar={salvar} />}
    </>
  );
}

function Conteudo({
  dados,
  salvo,
  onSalvar,
}: {
  dados: DadosDaTela;
  salvo: boolean;
  onSalvar: (chave: string, entrada: unknown) => Promise<string | null>;
}) {
  const resumo = resumirAtivacao(dados.passos);
  const grupo9 = dados.passos.filter((p) => p.numero === 9);
  // O grupo 9 entra na ordem certa: depois do 8 e antes do 10.
  const itens: Array<PassoAtivacao | "grupo9"> = [];
  for (const p of dados.passos) {
    if (p.numero !== 9) itens.push(p);
    else if (!itens.includes("grupo9")) itens.push("grupo9");
  }

  return (
    <div className="mt-4 space-y-4">
      {dados.avisos === null && (
        <Aviso tipo="atencao" className="text-rotulo">
          Não deu pra conferir agora os dados fiscais, o token e as peças da loja.
        </Aviso>
      )}
      {dados.avisos && dados.avisos.length > 0 && (
        <Aviso tipo="atencao" className="text-rotulo">
          <p className="font-medium">O programa conferiu e achou:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {dados.avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Aviso>
      )}

      <p className="text-corpo font-semibold text-texto">{resumo.texto}</p>
      {salvo && <AvisoDeSalvo>Passo salvo.</AvisoDeSalvo>}

      <ol className="space-y-3">
        {itens.map((item) =>
          item === "grupo9" ? (
            <li key="grupo9" className="rounded-2xl border border-linha p-4">
              <p className="text-corpo font-semibold text-texto">9. Prefeitura (só se o município não usa o Padrão Nacional)</p>
              <p className="mt-1 text-rotulo text-texto-2">
                São três partes. Se o município usa o Padrão Nacional, deixe as três como &quot;Não se aplica&quot;.
              </p>
              <ul className="mt-3 space-y-3">
                {grupo9.map((p) => (
                  <LinhaDoPasso key={chaveDaLinha(p)} passo={p} aninhado onSalvar={onSalvar} />
                ))}
              </ul>
            </li>
          ) : (
            <LinhaDoPasso key={chaveDaLinha(item)} passo={item} onSalvar={onSalvar} />
          ),
        )}
      </ol>
    </div>
  );
}

/** Muda quando o passo muda no banco: a linha volta a mostrar o que está guardado. */
function chaveDaLinha(p: PassoAtivacao) {
  return `${p.chave}|${p.situacao}|${p.responsavel ?? ""}|${p.observacao ?? ""}|${p.mudadoEm ?? ""}`;
}

function LinhaDoPasso({
  passo,
  aninhado = false,
  onSalvar,
}: {
  passo: PassoAtivacao;
  aninhado?: boolean;
  onSalvar: (chave: string, entrada: unknown) => Promise<string | null>;
}) {
  const [situacao, setSituacao] = useState<string>(passo.situacao);
  const [responsavel, setResponsavel] = useState<string>(passo.responsavel ?? "");
  const [observacao, setObservacao] = useState(passo.observacao ?? "");
  const [erroDaLinha, setErroDaLinha] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function aoEnviar(e: FormEvent) {
    e.preventDefault();
    setSalvando(true);
    setErroDaLinha(null);
    const mensagem = await onSalvar(passo.chave, { situacao, responsavel, observacao });
    setErroDaLinha(mensagem);
    setSalvando(false);
  }

  const mudou =
    passo.mudadoEm &&
    `Mudou em ${diaBrasileiro(diaLocal(passo.mudadoEm))}${passo.mudadoPorNome ? ` por ${passo.mudadoPorNome}` : ""}`;

  return (
    <li className={aninhado ? "" : "rounded-2xl border border-linha p-4"}>
      <form onSubmit={aoEnviar} noValidate>
        <p className="text-corpo font-semibold text-texto">
          {aninhado ? "" : `${passo.numero}. `}
          <span>{passo.titulo}</span>
        </p>
        <p className="mt-1 text-rotulo text-texto-2">{passo.explicacao}</p>
        <p className="mt-1 text-rotulo text-texto-2">
          Situação: {ROTULO_SITUACAO[passo.situacao]}
          {passo.responsavel ? ` · De quem é: ${ROTULO_RESPONSAVEL[passo.responsavel]}` : ""}
          {mudou ? ` · ${mudou}` : ""}
        </p>

        <div className="mt-3 grid gap-3 sm:grid-cols-[12rem_12rem_1fr]">
          <label className="sakura-rotulo">
            Situação
            <select
              aria-label={`Situação: ${passo.titulo}`}
              value={situacao}
              onChange={(e) => setSituacao(e.target.value)}
              className="sakura-campo"
            >
              {SITUACOES_PASSO.map((s) => (
                <option key={s} value={s}>
                  {ROTULO_SITUACAO[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="sakura-rotulo">
            De quem é
            <select
              aria-label={`Responsável: ${passo.titulo}`}
              value={responsavel}
              onChange={(e) => setResponsavel(e.target.value)}
              className="sakura-campo"
            >
              <option value="">Sem responsável</option>
              {RESPONSAVEIS_PASSO.map((r) => (
                <option key={r} value={r}>
                  {ROTULO_RESPONSAVEL[r]}
                </option>
              ))}
            </select>
          </label>
          <label className="sakura-rotulo">
            Observação
            <input
              type="text"
              autoComplete="off"
              aria-label={`Observação: ${passo.titulo}`}
              aria-invalid={erroDaLinha ? true : undefined}
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              placeholder={`Até ${LIMITE_OBSERVACAO} letras`}
              className="sakura-campo"
            />
            <span className="text-rotulo font-normal text-texto-2">{AVISO_SEGREDO}</span>
          </label>
        </div>

        {erroDaLinha && (
          <span role="alert" className="mt-2 block text-rotulo text-perigo">
            {erroDaLinha}
          </span>
        )}
        <div className="mt-3">
          <Botao type="submit" variante="secundario" disabled={salvando} aria-label={`Salvar: ${passo.titulo}`}>
            {salvando ? "Salvando..." : "Salvar"}
          </Botao>
        </div>
      </form>
    </li>
  );
}
