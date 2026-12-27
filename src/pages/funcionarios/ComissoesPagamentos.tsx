// As peças da tela de Comissões que tratam de comissão JÁ PAGA (item TL-46.1):
// registrar o pagamento, o recibo pra imprimir e o histórico. As contas
// (retrato, comparação, "já pago em outro período") estão em
// schemas/comissoesPagas.ts — aqui é só tela.
import { zodResolver } from "@hookform/resolvers/zod";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AcoesDaLinha } from "@/components/AcoesDaLinha";
import { Botao } from "@/components/Botao";
import { Modal } from "@/components/Modal";
import { diaBrasileiro as dataBr, hojeLocal } from "@/lib/datas";
import { registrarComissaoPaga } from "@/lib/comissoesFechamentos";
import { mensagemDeErro } from "@/lib/errors";
import { montarHtmlReciboComissao } from "@/lib/reciboComissao";
import type { ComissaoFuncionario } from "@/schemas/comissoes";
import type { JaPagoEmOutroPeriodo } from "@/schemas/comissoesPagas";
import { formatarMoeda } from "@/schemas/dinheiro";
import type { ComissaoFechamento } from "@/types/comissaoFechamento";
import { Aviso } from "@/components/Aviso";
import { MensagemDeErro } from "./campos/FormCompartilhado";
import { montarPagamento, valorSugeridoDoPagamento } from "./pagamentoDaComissao";
import { useDesfazerPagamento } from "./useDesfazerPagamento";

const campo = "sakura-campo";

const pagamentoSchema = z.object({
  valorPago: z.string().refine((v) => v.trim() !== "" && Number(v) >= 0, "Informe o valor pago (pode ser zero)."),
  dataPagamento: z.string().min(1, "Informe a data do pagamento."),
  observacao: z.string(),
});
type PagamentoValues = z.infer<typeof pagamentoSchema>;

export function RegistrarPagamentoModal({
  lojaId,
  linha,
  de,
  ate,
  jaPago,
  onRegistrado,
  onFechar,
}: {
  lojaId: string;
  linha: ComissaoFuncionario;
  de: string;
  ate: string;
  jaPago: JaPagoEmOutroPeriodo;
  onRegistrado: () => Promise<void>;
  onFechar: () => void;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<PagamentoValues>({
    resolver: zodResolver(pagamentoSchema),
    defaultValues: {
      valorPago: String(valorSugeridoDoPagamento(linha)),
      dataPagamento: hojeLocal(),
      observacao: "",
    },
  });

  async function aoRegistrar(valores: PagamentoValues) {
    setErro(null);
    try {
      await registrarComissaoPaga(
        montarPagamento({
          lojaId,
          linha,
          de,
          ate,
          valorPago: Number(valores.valorPago),
          dataPagamento: valores.dataPagamento,
          observacao: valores.observacao.trim() || null,
        }),
      );
      await onRegistrado();
    } catch (err) {
      console.error("Erro ao registrar pagamento de comissão:", err);
      setErro(mensagemDeErro(err));
    }
  }

  return (
    <Modal
      titulo="Registrar pagamento de comissão"
      onFechar={onFechar}
      rodape={
        <>
          <Botao variante="fantasma" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" form="form-registrar-pagamento" variante="principal" ocupado={isSubmitting}>
            {isSubmitting ? "Registrando..." : "Registrar pagamento"}
          </Botao>
        </>
      }
    >
      <form id="form-registrar-pagamento" onSubmit={handleSubmit(aoRegistrar)} className="space-y-3 text-corpo">
        <p className="text-texto-2">
          <strong className="text-texto">{linha.nome}</strong> — de {dataBr(de)} a {dataBr(ate)}.
          Calculado: <strong className="text-texto">{formatarMoeda(linha.comissaoTotal)}</strong>.
        </p>
        <p className="text-rotulo text-texto-2">
          O sistema guarda um retrato das OS que formaram esse valor. Se alguma delas for editada
          depois, esta tela avisa — o valor pago não muda sozinho.
        </p>

        {jaPago.valor !== 0 && (
          <Aviso tipo="atencao">
            Cuidado: {formatarMoeda(jaPago.valor)} desse valor vem de OS que já entraram num pagamento
            anterior (OS {jaPago.numeros.join(", ")}). Confira pra não pagar duas vezes.
          </Aviso>
        )}

        {erro && <Aviso tipo="perigo" role="alert">{erro}</Aviso>}

        <div className="grid grid-cols-2 gap-4">
          <label className="sakura-rotulo">
            Valor pago
            <input
              type="number"
              min="0"
              step="0.01"
              aria-invalid={errors.valorPago ? true : undefined}
              {...register("valorPago")}
              className={campo}
            />
            {errors.valorPago && <MensagemDeErro>{errors.valorPago.message}</MensagemDeErro>}
          </label>
          <label className="sakura-rotulo">
            Data do pagamento
            <input
              type="date"
              aria-invalid={errors.dataPagamento ? true : undefined}
              {...register("dataPagamento")}
              className={campo}
            />
            {errors.dataPagamento && <MensagemDeErro>{errors.dataPagamento.message}</MensagemDeErro>}
          </label>
          <label className="sakura-rotulo col-span-2">
            Observação (opcional — vale, adiantamento…)
            <input type="text" {...register("observacao")} className={campo} />
          </label>
        </div>
      </form>
    </Modal>
  );
}

export function ReciboComissaoModal({
  nomeLoja,
  pagamento,
  onFechar,
}: {
  nomeLoja: string;
  pagamento: ComissaoFechamento;
  onFechar: () => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const html = montarHtmlReciboComissao({ nomeLoja, pagamento });
  return (
    <Modal
      titulo={`Recibo de comissão — ${pagamento.funcionario_nome}`}
      onFechar={onFechar}
      rodape={
        <>
          <Botao variante="fantasma" onClick={onFechar}>
            Fechar
          </Botao>
          <Botao variante="principal" onClick={() => iframeRef.current?.contentWindow?.print()}>
            Imprimir
          </Botao>
        </>
      }
    >
      {/* O recibo é um papel: fica branco nos dois temas, porque é o que sai na impressora. */}
      <iframe
        ref={iframeRef}
        title="Pré-visualização do recibo de comissão"
        srcDoc={html}
        className="h-96 w-full rounded-xl border border-linha-forte bg-white"
      />
    </Modal>
  );
}

export function HistoricoPagamentos({
  pagamentos,
  podeDesfazer,
  onRecibo,
  onDesfeito,
}: {
  pagamentos: ComissaoFechamento[];
  podeDesfazer: boolean;
  onRecibo: (p: ComissaoFechamento) => void;
  onDesfeito: () => Promise<void>;
}) {
  const { desfazer, janela, erro } = useDesfazerPagamento(onDesfeito);
  if (pagamentos.length === 0) return null;

  return (
    <section>
      {janela}
      <h2 className="mb-3 text-corpo font-semibold text-texto">Pagamentos já registrados</h2>
      {erro && (
        <Aviso tipo="perigo" role="alert" className="mb-3">
          {erro}
        </Aviso>
      )}
      <div className="sakura-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="sakura-tabela">
            <thead>
              <tr>
                <th>Funcionário</th>
                <th>Período</th>
                <th className="text-right">Pago</th>
                <th>Em</th>
                <th>
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pagamentos.map((p) => (
                <tr key={p.id}>
                  <td className="font-medium text-texto">{p.funcionario_nome}</td>
                  <td>
                    {dataBr(p.periodo_inicio)} a {dataBr(p.periodo_fim)}
                  </td>
                  <td className="text-right tabular-nums">{formatarMoeda(p.valor_pago)}</td>
                  <td>{dataBr(p.data_pagamento)}</td>
                  <td className="text-right">
                    {/* "Recibo" à vista; o "Desfazer" (que apaga o registro) vai
                        pro "⋯", em vermelho e longe de qualquer "Pagar". */}
                    <AcoesDaLinha
                      descricao={`o pagamento de ${p.funcionario_nome}`}
                      acoes={[
                        { tipo: "texto", rotulo: "Recibo", aoClicar: () => onRecibo(p) },
                        ...(podeDesfazer
                          ? [
                              {
                                tipo: "menu" as const,
                                rotulo: "Desfazer pagamento",
                                grava: true,
                                perigosa: true,
                                aoClicar: () => void desfazer(p),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
