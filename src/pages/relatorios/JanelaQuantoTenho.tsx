import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { CampoDoMolde } from "@/components/molde/CampoDoMolde";
import { MoldeFormulario, SecaoDoFormulario } from "@/components/molde/MoldeFormulario";
import { mensagemDeErro } from "@/lib/errors";
import {
  paraValorInformado,
  saldoInformadoFormSchema,
  saldoInformadoVazio,
  type SaldoInformadoFormValues,
} from "@/schemas/saldoInformado";
import type { SaldoInformado } from "@/types/saldoInformado";

/**
 * A janela de informar (ou trocar) o "quanto tenho hoje" (#1177). Formulário
 * curto, então é o `MoldeFormulario` em janela. Quem grava é a página (com o
 * `hojeLocal()` como dia informado); a janela só devolve o valor em reais.
 */
export function JanelaQuantoTenho({
  atual,
  aoSalvar,
  aoFechar,
}: {
  atual: SaldoInformado | null;
  aoSalvar: (valor: number) => Promise<void>;
  aoFechar: () => void;
}) {
  const [erro, setErro] = useState<string | undefined>();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SaldoInformadoFormValues>({
    resolver: zodResolver(saldoInformadoFormSchema),
    defaultValues: saldoInformadoVazio(atual),
  });

  async function salvar(valores: SaldoInformadoFormValues) {
    setErro(undefined);
    try {
      await aoSalvar(paraValorInformado(valores));
      aoFechar();
    } catch (err) {
      console.error("Erro ao salvar o quanto tenho hoje:", err);
      setErro(mensagemDeErro(err));
    }
  }

  return (
    <MoldeFormulario
      em="janela"
      titulo="Quanto tenho hoje"
      descricao="O dinheiro da loja hoje, no caixa e no banco. O gráfico dos próximos dias começa deste valor."
      rotuloDoEnviar="Salvar valor"
      aoEnviar={handleSubmit(salvar)}
      aoCancelar={aoFechar}
      erro={erro}
    >
      <SecaoDoFormulario>
        <CampoDoMolde
          rotulo="Valor em reais"
          obrigatorio
          erro={errors.valor?.message}
          ajuda="Se a conta está no vermelho, use o sinal de menos: -300,00."
        >
          {(campo) => (
            <input
              {...campo}
              // Texto, não número: o `type="number"` lia "1.500,00" como 1,5
              // (revisão do #1279). Quem entende o jeito brasileiro é o esquema.
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,00"
              {...register("valor")}
              className={`${campo.className} text-right tabular-nums`}
            />
          )}
        </CampoDoMolde>
      </SecaoDoFormulario>
    </MoldeFormulario>
  );
}
