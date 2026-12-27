import { useEffect, useId, useRef, useState } from "react";
import { mensagemDeErro } from "@/lib/errors";
import { MOTIVOS_PRONTOS_DA_LIBERACAO, problemaDoMotivoDaLiberacao } from "@/schemas/conferencia";
import { AvisoDeErro } from "./Aviso";
import { Botao } from "./Botao";
import { Modal } from "./Modal";
import { usePodeGravar } from "@/hooks/usePodeGravar";
import { TEXTO_SO_CONSULTA } from "@/types/operador";

/**
 * O "Liberar mesmo assim" (#1108): o link discreto, na lista de conferências,
 * de quem tem a permissão `liberar_conferencia`. Abre a janela de confirmar
 * (o mesmo visual da `JanelaDeConfirmar`: Cancelar à esquerda, uma ação à
 * direita, Esc cancela) com:
 * - o que está sendo liberado;
 * - os motivos prontos, pra clicar (um clique preenche o campo);
 * - o campo do motivo, obrigatório (a regra é `problemaDoMotivoDaLiberacao`,
 *   a mesma que o banco confere).
 *
 * Por que não a `JanelaDeConfirmar` pronta: ela responde uma vez só e fecha, e
 * aqui o "Liberar" precisa poder recusar (motivo vazio, banco sem resposta)
 * e deixar a janela aberta com a frase.
 *
 * Quem grava é `aoLiberar` (de quem chamou); aqui só se pergunta.
 */
export function LiberarMesmoAssim({
  itens,
  aoLiberar,
}: {
  /** O que vai ser liberado, em palavras: "KM de entrada", "Veículo". */
  itens: readonly string[];
  aoLiberar: (motivo: string) => Promise<void>;
}) {
  const [aberta, setAberta] = useState(false);
  const podeGravar = usePodeGravar();
  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        disabled={!podeGravar}
        title={podeGravar ? undefined : TEXTO_SO_CONSULTA}
        className="rounded text-rotulo text-texto-2 underline underline-offset-2 transition-colors hover:text-texto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acao-clara"
      >
        Liberar mesmo assim
      </button>
      {aberta && (
        <JanelaDaLiberacao
          itens={itens}
          aoLiberar={aoLiberar}
          aoFechar={() => setAberta(false)}
        />
      )}
    </>
  );
}

function JanelaDaLiberacao({
  itens,
  aoLiberar,
  aoFechar,
}: {
  itens: readonly string[];
  aoLiberar: (motivo: string) => Promise<void>;
  aoFechar: () => void;
}) {
  const campoId = useId();
  const problemaId = useId();
  const [motivo, setMotivo] = useState("");
  const [problema, setProblema] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const campoRef = useRef<HTMLInputElement>(null);
  const ocupadoRef = useRef(false);

  // O Modal põe o foco no ✕ ao abrir; o efeito dele roda antes deste (é o
  // filho), então o foco passa pro campo do motivo, que é o que falta.
  useEffect(() => {
    campoRef.current?.focus();
  }, []);

  // O Esc é desta janela, mesmo aberta por cima da lista de conferências (que
  // também escuta o Esc, e fecharia primeiro). Pego antes de todos e marcado
  // como usado, como na `JanelaDeConfirmar`.
  const fecharRef = useRef(aoFechar);
  fecharRef.current = aoFechar;
  useEffect(() => {
    function aoTeclar(evento: KeyboardEvent) {
      if (evento.key !== "Escape" || evento.defaultPrevented) return;
      evento.preventDefault();
      if (!ocupadoRef.current) fecharRef.current();
    }
    document.addEventListener("keydown", aoTeclar, true);
    return () => document.removeEventListener("keydown", aoTeclar, true);
  }, []);

  async function liberar() {
    if (ocupadoRef.current) return;
    const falta = problemaDoMotivoDaLiberacao(motivo);
    if (falta) {
      setProblema(falta);
      campoRef.current?.focus();
      return;
    }
    ocupadoRef.current = true;
    setOcupado(true);
    setErro(null);
    try {
      await aoLiberar(motivo.trim());
      aoFechar();
    } catch (err) {
      setErro(mensagemDeErro(err));
      ocupadoRef.current = false;
      setOcupado(false);
    }
  }

  return (
    <Modal
      titulo="Liberar mesmo assim?"
      onFechar={() => {
        if (!ocupadoRef.current) aoFechar();
      }}
      rodape={
        <>
          <Botao variante="fantasma" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao variante="principal" onClick={() => void liberar()} ocupado={ocupado}>
            {ocupado ? "Liberando..." : "Liberar"}
          </Botao>
        </>
      }
    >
      <div className="space-y-4">
        {erro && <AvisoDeErro className="text-corpo">{erro}</AvisoDeErro>}
        <div className="space-y-1">
          <p className="text-corpo text-texto-2">Vai liberar esta OS pra encerrar sem:</p>
          <ul className="list-disc pl-5 text-corpo font-semibold text-texto">
            {itens.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="text-rotulo text-texto-2">O motivo fica gravado na OS, com o seu nome.</p>
        </div>
        <div className="space-y-2">
          <label htmlFor={campoId} className="block text-rotulo font-semibold text-texto">
            Motivo
          </label>
          <div role="group" aria-label="Motivos prontos" className="flex flex-wrap gap-2">
            {MOTIVOS_PRONTOS_DA_LIBERACAO.map((pronto) => (
              <Botao
                key={pronto}
                variante="secundario"
                tamanho="pequeno"
                aria-pressed={motivo.trim() === pronto}
                onClick={() => {
                  setMotivo(pronto);
                  setProblema(null);
                  campoRef.current?.focus();
                }}
              >
                {pronto}
              </Botao>
            ))}
          </div>
          <input
            ref={campoRef}
            id={campoId}
            type="text"
            value={motivo}
            placeholder="Ou escreva o motivo"
            onChange={(e) => {
              setMotivo(e.target.value);
              setProblema(null);
            }}
            onKeyDown={(e) => {
              // A janela não tem <form>: o Enter libera, como o botão.
              if (e.key === "Enter") {
                e.preventDefault();
                void liberar();
              }
            }}
            aria-invalid={problema ? true : undefined}
            aria-describedby={problema ? problemaId : undefined}
            className="sakura-campo w-full"
          />
          {problema && (
            <p id={problemaId} role="alert" className="text-rotulo text-perigo">
              {problema}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
