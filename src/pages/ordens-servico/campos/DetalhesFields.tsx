import { useId, useRef, useState } from "react";
import type { FieldErrors, UseFormRegister, UseFormSetValue, UseFormWatch } from "react-hook-form";
import {
  AvisoNoCampo,
  avisoDispensado,
  dispensarAviso,
  useAvisoAoSair,
} from "@/components/AvisoNoCampo";
import { Botao } from "@/components/Botao";
import { CampoOrigem } from "@/components/CampoOrigem";
import { Combobox } from "@/components/Combobox";
import { ultimoKmConhecido } from "@/schemas/avisosOrdemServico";
import { ocorrenciasDaRegra } from "@/schemas/conferencia";
import { origemSugerida } from "@/schemas/origemCliente";
import type { OrdemServicoFormValues } from "@/schemas/ordemServico";
import type { Cliente } from "@/types/cliente";
import type { FuncionarioPublico } from "@/types/funcionario";
import type { OrdemParaKmDoVeiculo } from "@/lib/ordensServico";
import { Campo, inputClasse } from "./FormCompartilhado";

export function DetalhesFields({
  register,
  watch,
  setValue,
  errors,
  clientes,
  funcionarios,
  ordens,
  ordemAtualId,
  onCadastrarCliente,
  onCadastrarVeiculo,
  travarClienteEVeiculo = false,
  travarVendedor = false,
}: {
  register: UseFormRegister<OrdemServicoFormValues>;
  watch: UseFormWatch<OrdemServicoFormValues>;
  setValue: UseFormSetValue<OrdemServicoFormValues>;
  errors: FieldErrors<OrdemServicoFormValues>;
  clientes: Cliente[];
  funcionarios: FuncionarioPublico[];
  /** Ordens já existentes da loja — só pra saber o KM da última passagem. */
  ordens: OrdemParaKmDoVeiculo[];
  /** A OS aberta na tela, quando é edição: não serve de referência pra ela mesma. */
  ordemAtualId?: string;
  onCadastrarCliente: () => void;
  onCadastrarVeiculo: () => void;
  /** OS faturada: o banco não muda mais cliente nem veículo (0116, #1325). */
  travarClienteEVeiculo?: boolean;
  /** OS faturada: o vendedor mexe na comissão, só o administrador corrige (0116, #1325). */
  travarVendedor?: boolean;
}) {
  const clienteId = watch("cliente_id");
  const veiculoId = watch("veiculo_id");
  const kmDigitado = watch("km_entrada");

  const clienteEscolhido = clientes.find((c) => c.id === clienteId);
  const veiculosDoCliente = clienteEscolhido?.veiculos ?? [];

  const ultimoKm = ultimoKmConhecido(veiculoId, veiculosDoCliente, ordens, ordemAtualId);

  // Os avisos da km (#1106), da tabela de conferências (#1105): a que falta
  // e a menor que a da última passagem. Aparecem só depois de sair do campo.
  const registroKm = register("km_entrada");
  // Pra onde o foco volta depois de "o painel foi trocado" (#1294).
  const campoKmRef = useRef<HTMLInputElement | null>(null);
  const avisoAoSairDaKm = useAvisoAoSair();
  const idDoAvisoDaKm = useId();
  // "O painel foi trocado" vale pra esta OS (guardado neste computador); na
  // OS nova, que ainda não tem id, vale enquanto ela estiver aberta.
  const chaveDoPainel = ordemAtualId ? `km_menor:${ordemAtualId}` : null;
  const [painelTrocadoAgora, setPainelTrocadoAgora] = useState(false);
  const painelTrocado = painelTrocadoAgora || (chaveDoPainel != null && avisoDispensado(chaveDoPainel));
  function painelFoiTrocado() {
    if (chaveDoPainel) dispensarAviso(chaveDoPainel);
    setPainelTrocadoAgora(true);
  }
  const conferenciaDaKm = { veiculo_id: veiculoId || null, km_entrada: kmDigitado, ultimo_km: ultimoKm, itens: [] };
  const fraseDaKm = avisoAoSairDaKm.mostrar
    ? (ocorrenciasDaRegra("km_faltando", conferenciaDaKm)[0] ??
      (painelTrocado ? undefined : ocorrenciasDaRegra("km_menor", conferenciaDaKm)[0]))
    : undefined;

  function escolherCliente(novoClienteId: string) {
    setValue("cliente_id", novoClienteId, { shouldValidate: true, shouldDirty: true });

    // Cliente com um carro só não deveria exigir uma segunda escolha — é o
    // caso da esmagadora maioria, e cada campo a menos no balcão conta
    // (item TR-02.5 do guia: não pedir de novo o que o sistema já sabe).
    // Com dois ou mais, escolher por conta própria seria adivinhação.
    const veiculos = clientes.find((c) => c.id === novoClienteId)?.veiculos ?? [];
    setValue("veiculo_id", veiculos.length === 1 ? veiculos[0].id : "", { shouldDirty: true });
  }

  return (
    <section className="grid grid-cols-2 gap-4">
      <Campo label="Cliente" obrigatorio erro={errors.cliente_id?.message}>
        <Combobox
          tamanho="filtro"
          opcoes={clientes.map((cliente) => ({ valor: cliente.id, rotulo: cliente.nome }))}
          valor={clienteId}
          onMudar={escolherCliente}
          desabilitado={travarClienteEVeiculo}
          opcaoVazia="Selecione o cliente"
          placeholder="Selecione o cliente"
          acaoExtra={{ rotulo: "+ Cadastrar cliente novo", onAcionar: onCadastrarCliente }}
        />
      </Campo>

      <Campo label="Veículo">
        <Combobox
          tamanho="filtro"
          opcoes={veiculosDoCliente.map((veiculo) => ({
            valor: veiculo.id,
            rotulo: `${veiculo.placa} — ${veiculo.marca ?? ""} ${veiculo.modelo ?? ""}`,
          }))}
          valor={veiculoId}
          onMudar={(v) => setValue("veiculo_id", v, { shouldDirty: true })}
          desabilitado={!clienteId || travarClienteEVeiculo}
          opcaoVazia="Sem veículo vinculado"
          placeholder="Sem veículo vinculado"
          acaoExtra={
            clienteId
              ? { rotulo: "+ Cadastrar veículo novo", onAcionar: onCadastrarVeiculo }
              : undefined
          }
        />
      </Campo>

      {travarClienteEVeiculo && (
        <p className="col-span-2 text-rotulo text-texto-2">
          Depois de faturada, cliente e veículo não mudam mais.
        </p>
      )}

      <Campo label="Vendedor / atendente">
        <Combobox
          tamanho="filtro"
          opcoes={funcionarios.map((funcionario) => ({
            valor: funcionario.id,
            rotulo: funcionario.nome,
          }))}
          valor={watch("vendedor_id")}
          onMudar={(v) => setValue("vendedor_id", v, { shouldDirty: true })}
          desabilitado={travarVendedor}
          placeholder="Selecione o vendedor"
        />
        {travarVendedor && (
          <span className="text-rotulo text-texto-2">Depois de faturada, só o administrador corrige.</span>
        )}
      </Campo>

      {/* A km fica logo abaixo do veículo (#1106): é dele que ela fala.
          A referência e o aviso ficam FORA do <label> do campo: um <button>
          dentro de um <label> é HTML inválido, e o clique nele acabaria
          rebatendo no próprio input. */}
      <div className="flex min-w-0 flex-col gap-1.5">
        <Campo label="KM de entrada">
          <input
            type="number"
            inputMode="numeric"
            {...registroKm}
            ref={(el) => {
              registroKm.ref(el);
              campoKmRef.current = el;
            }}
            onChange={(e) => {
              avisoAoSairDaKm.aoDigitar();
              return registroKm.onChange(e);
            }}
            onBlur={(e) => {
              avisoAoSairDaKm.aoSair();
              return registroKm.onBlur(e);
            }}
            aria-describedby={fraseDaKm ? idDoAvisoDaKm : undefined}
            className={inputClasse}
          />
        </Campo>

        {/* O KM anterior aparece como referência, e só entra no campo se
            alguém clicar em "usar a última" — de propósito. Preencher sozinho
            pareceria um atalho, mas o KM de entrada é o do painel do carro
            HOJE: aceitar o valor antigo no automático estragaria justamente
            o histórico que esse campo existe pra formar. */}
        {ultimoKm != null && (
          <div className="flex flex-wrap items-center gap-2 text-rotulo text-texto-2">
            <span>Última passagem: {ultimoKm.toLocaleString("pt-BR")} km</span>
            {kmDigitado.trim() === "" && (
              <Botao
                tamanho="pequeno"
                variante="secundario"
                onClick={() => {
                  setValue("km_entrada", String(ultimoKm), { shouldDirty: true });
                  // O botão some ao preencher: o foco volta pro campo, senão
                  // cai no topo da página (clique a clique, 11/12/2026).
                  campoKmRef.current?.focus();
                }}
              >
                usar a última ({ultimoKm.toLocaleString("pt-BR")})
              </Botao>
            )}
          </div>
        )}
        {fraseDaKm && (
          <AvisoNoCampo
            id={idDoAvisoDaKm}
            frase={fraseDaKm.frase}
            acao={
              fraseDaKm.regra === "km_menor"
                ? { rotulo: "o painel foi trocado", aoClicar: painelFoiTrocado, focoVoltaPara: campoKmRef }
                : undefined
            }
          />
        )}
      </div>

      {/* "De onde veio" DESTA vez (#1021). Na OS/orçamento novo, já vem com
          a do cliente; na edição, mostra a gravada na OS (sem sugestão). */}
      <CampoOrigem
        registroOrigem={register("origem")}
        registroDetalhe={register("origem_detalhe")}
        sugestao={ordemAtualId ? undefined : origemSugerida(clienteEscolhido)}
        origemAtual={watch("origem")}
        onSugerir={(origem) => setValue("origem", origem, { shouldDirty: true })}
      />

      <Campo label="Observação" className="col-span-2">
        <textarea rows={2} {...register("descricao_problema")} className={inputClasse} />
      </Campo>
    </section>
  );
}
