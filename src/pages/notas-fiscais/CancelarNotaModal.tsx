import { useId, useState } from "react";
import { Botao } from "@/components/Botao";
import { useConfirmar } from "@/components/JanelaDeConfirmar";
import { Modal } from "@/components/Modal";
import { avisar } from "@/lib/avisoQueSome";
import { mensagemDeErro } from "@/lib/errors";
import { cancelarArquivoEmitido } from "@/lib/notasFiscais";
import type { NotaFiscalArquivo } from "@/types/notaFiscal";
import { AvisoDeErro } from "@/components/Aviso";
import { nomeDaNota, notaComCliente } from "./nomeDaNota";

interface CancelarNotaModalProps {
  arquivo: NotaFiscalArquivo;
  onFechar: () => void;
  onCancelado: () => void;
  /**
   * Antes de mandar, a última pergunta na `JanelaDeConfirmar`, com o número e
   * o cliente (#1095; #1079, item 1). Ligado em Notas Fiscais. A OS e a venda
   * de balcão usam esta mesma janela e seguem como antes até a Sofia decidir
   * levar a pergunta pra lá também (fora da lista de arquivos da #1095).
   */
  perguntarAntes?: boolean;
}

// A Focus NFe exige uma justificativa com pelo menos 15 caracteres pra
// cancelar uma nota — validar aqui evita mandar a chamada só pra ela voltar
// com um erro de validação sobre o tamanho do texto.
const TAMANHO_MINIMO_JUSTIFICATIVA = 15;

export function CancelarNotaModal({
  arquivo,
  onFechar,
  onCancelado,
  perguntarAntes = false,
}: CancelarNotaModalProps) {
  const [justificativa, setJustificativa] = useState("");
  const [cancelando, setCancelando] = useState(false);
  const [erro, setErro] = useState("");
  const contadorId = useId();
  const { confirmar, janela } = useConfirmar();

  async function handleConfirmar() {
    if (cancelando) return;
    const motivo = justificativa.trim();
    // A última palavra antes de ir lá fora (#1095; #1079, item 1): qual nota,
    // de quem, e o motivo que vai junto. Começa no "Cancelar" (Enter sem
    // pensar não cancela nada).
    if (perguntarAntes) {
      const sim = await confirmar({
        acao: "Cancelar a nota",
        item: notaComCliente(arquivo),
        explicacao: (
          <div className="space-y-2">
            <p>Ela deixa de valer na SEFAZ/prefeitura agora, e isso não dá pra desfazer.</p>
            <p>
              Justificativa: <span className="font-medium text-texto">“{motivo}”</span>
            </p>
          </div>
        ),
        botao: "Sim, cancelar a nota",
      });
      if (!sim) return;
    }
    setErro("");
    setCancelando(true);
    try {
      // O porteiro (TR-04.2) confere se esta loja emitiu a nota e se quem
      // pede tem o módulo Notas Fiscais — a tela não precisa mais do token.
      await cancelarArquivoEmitido(arquivo, motivo);
      avisar(`Nota ${nomeDaNota(arquivo)} cancelada`);
      onCancelado();
      onFechar();
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setCancelando(false);
    }
  }

  const justificativaValida = justificativa.trim().length >= TAMANHO_MINIMO_JUSTIFICATIVA;
  const faltam = TAMANHO_MINIMO_JUSTIFICATIVA - justificativa.trim().length;
  const ordem = arquivo.ordem_servico;
  const cliente = ordem?.cliente?.nome;

  // O botão de confirmar é o vermelho (`perigo`): é o único lugar da tela que
  // desfaz uma nota lá fora, e não volta atrás.
  return (
    <>
      <Modal
        // Sem a pergunta (OS e venda de balcão), o título e o botão são os de
        // sempre; o número e o cliente aparecem no texto, logo abaixo.
        titulo={perguntarAntes ? `Cancelar a nota ${nomeDaNota(arquivo)}` : "Cancelar nota fiscal"}
        onFechar={onFechar}
        rodape={
          <>
            <Botao variante="fantasma" onClick={onFechar}>
              Voltar
            </Botao>
            <Botao
              variante="perigo"
              onClick={handleConfirmar}
              disabled={!justificativaValida}
              ocupado={cancelando}
            >
              {cancelando ? "Cancelando..." : perguntarAntes ? "Cancelar nota" : "Confirmar cancelamento"}
            </Botao>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-corpo text-texto">
            Isso cancela a nota <strong>{nomeDaNota(arquivo)}</strong>
            {cliente && (
              <>
                {" "}
                de <strong>{cliente}</strong>
              </>
            )}{" "}
            direto na SEFAZ/prefeitura, pelo serviço de notas. Não dá pra desfazer.
          </p>

          <label className="sakura-rotulo">
            <span>
              Justificativa <span className="text-perigo">*</span> (mínimo{" "}
              {TAMANHO_MINIMO_JUSTIFICATIVA} caracteres)
            </span>
            <textarea
              value={justificativa}
              onChange={(e) => setJustificativa(e.target.value)}
              rows={3}
              aria-describedby={contadorId}
              placeholder="Ex: nota emitida por engano, valor errado, teste do sistema..."
              className="sakura-campo"
            />
          </label>
          <p id={contadorId} className="-mt-2 text-meta text-texto-2">
            {justificativaValida
              ? `Pronto: já dá pra ${perguntarAntes ? "cancelar" : "confirmar"}.`
              : `Falta${faltam === 1 ? "" : "m"} ${faltam} caractere${faltam === 1 ? "" : "s"}.`}
          </p>

          {erro && <AvisoDeErro>{erro}</AvisoDeErro>}
        </div>
      </Modal>
      {janela}
    </>
  );
}
