import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { AvisoRascunho } from "@/components/AvisoRascunho";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { useRascunho } from "@/hooks/useRascunhoFormulario";
import { ehErroDeRede, mensagemDeErro } from "@/lib/errors";
import {
  type ClienteFormValues,
  avisoDocumentoSalvo,
  criarClienteFormSchema,
  paraNovoCliente,
  paraValoresFormulario,
  paraVeiculosPreenchidos,
} from "@/schemas/cliente";
import type { Cliente, NovoCliente, VeiculoFormulario } from "@/types/cliente";
import { MoldeFormulario, SecaoDoFormulario } from "@/components/molde/MoldeFormulario";
import { DadosClienteFields } from "./campos/DadosClienteFields";
import { EnderecoFields } from "./campos/EnderecoFields";
import { useVeiculosDoCliente } from "./campos/VeiculosFields";

interface ClienteFormProps {
  clienteExistente?: Cliente;
  onSalvar: (cliente: NovoCliente, veiculos: VeiculoFormulario[]) => Promise<void>;
  onCancelar: () => void;
}

export function ClienteForm({
  clienteExistente,
  onSalvar,
  onCancelar,
}: ClienteFormProps) {
  const [erro, setErro] = useState<string | null>(null);
  const resolver = useMemo(() => zodResolver(criarClienteFormSchema()), []);

  const {
    register,
    control,
    watch,
    setValue,
    reset,
    handleSubmit,
    setFocus,
    formState: { errors },
  } = useForm<ClienteFormValues>({
    // Documento preenchido e errado trava o salvar, mesmo no cliente antigo
    // (barrada no cadastro, 11/12/2026); vazio só avisa. O aviso do campo
    // aparece antes da tentativa.
    resolver,
    defaultValues: paraValoresFormulario(clienteExistente),
  });

  // A lista fica dentro do <form>; a janela do veículo, depois dele (#1130).
  const veiculos = useVeiculosDoCliente({ control, register, watch });

  const rascunho = useRascunho(
    `rascunho-cliente-${clienteExistente?.id ?? "novo"}`,
    watch,
    reset,
  );

  // A página é só o formulário: o cursor já vai pro Nome (onde se digita).
  useEffect(() => {
    setFocus("nome");
  }, [setFocus]);

  async function aoSubmeter(valores: ClienteFormValues) {
    setErro(null);
    try {
      await onSalvar(paraNovoCliente(valores), paraVeiculosPreenchidos(valores.veiculos));
      rascunho.limpar();
    } catch (err) {
      console.error("Erro ao salvar cliente:", err);
      // Sem rede: o que foi digitado vai pro rascunho na hora, não só aos 30 s.
      if (ehErroDeRede(err)) rascunho.salvarAgora();
      setErro(mensagemDeErro(err));
    }
  }

  return (
    <>
      <MoldeFormulario
        em="pagina"
        acimaDoTitulo={<BotaoVoltar onClick={onCancelar} />}
        titulo={clienteExistente ? "Editar cliente" : "Novo cliente"}
        rotuloDoEnviar={clienteExistente ? "Salvar alterações" : "Salvar cliente"}
        aoEnviar={handleSubmit(aoSubmeter)}
        aoCancelar={onCancelar}
        erro={erro ?? undefined}
      >
        {rascunho.rascunho && (
          <AvisoRascunho
            descricao="deste cliente"
            onRestaurar={rascunho.restaurar}
            onDescartar={rascunho.descartar}
          />
        )}

        <SecaoDoFormulario titulo="Dados do cliente">
          <div className="min-w-0 @xl:col-span-2">
            <DadosClienteFields
              register={register}
              errors={errors}
              tipoPessoa={watch("tipo_pessoa")}
              avisoDocumento={
                avisoDocumentoSalvo(
                  { cpf_cnpj: watch("cpf_cnpj"), tipo_pessoa: watch("tipo_pessoa") },
                  clienteExistente,
                ) ??
                (watch("cpf_cnpj").trim() === ""
                  ? "Sem CPF/CNPJ, a nota fiscal sai sem identificar o cliente."
                  : null)
              }
            />
          </div>
        </SecaoDoFormulario>

        <SecaoDoFormulario titulo="Endereço">
          <div className="min-w-0 @xl:col-span-2">
            <EnderecoFields register={register} setValue={setValue} />
          </div>
        </SecaoDoFormulario>

        <SecaoDoFormulario titulo="Veículos">
          <div className="min-w-0 @xl:col-span-2">{veiculos.lista}</div>
        </SecaoDoFormulario>
      </MoldeFormulario>
      {/* A janela do veículo é irmã do formulário, nunca filha (#1130). */}
      {veiculos.janelas}
    </>
  );
}
