import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { CampoDoMolde } from "@/components/molde/CampoDoMolde";
import { MoldeFormulario, SecaoDoFormulario } from "@/components/molde/MoldeFormulario";
import { mensagemDeErro } from "@/lib/errors";
import { buscarEnderecoPorCep } from "@/lib/viaCep";
import {
  fornecedorFormSchema,
  paraNovoFornecedor,
  type DadosDoFornecedor,
  paraValoresFormulario,
  type FornecedorFormValues,
} from "@/schemas/fornecedor";
import type { Fornecedor } from "@/types/fornecedor";

interface FornecedorFormProps {
  fornecedorExistente?: Fornecedor;
  onSalvar: (fornecedor: DadosDoFornecedor) => Promise<void>;
  onCancelar: () => void;
}

/**
 * O cadastro do fornecedor, em janela (molde de formulário da leva 8, #1098):
 * abre por cima da lista ou do perfil, sem empurrar a tela. Duas partes, na
 * ordem da conversa: quem é e como falar com ele, depois o endereço.
 */
export function FornecedorForm({ fornecedorExistente, onSalvar, onCancelar }: FornecedorFormProps) {
  const [erro, setErro] = useState<string | undefined>();
  const {
    register,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<FornecedorFormValues>({
    resolver: zodResolver(fornecedorFormSchema),
    defaultValues: paraValoresFormulario(fornecedorExistente),
  });
  const ufField = register("uf");
  const cepField = register("cep");

  async function aoSairDoCep(cep: string) {
    const endereco = await buscarEnderecoPorCep(cep);
    if (!endereco) return;
    setValue("rua", endereco.logradouro);
    setValue("bairro", endereco.bairro);
    setValue("cidade", endereco.localidade);
    setValue("uf", endereco.uf);
  }

  async function aoSubmeter(valores: FornecedorFormValues) {
    setErro(undefined);
    try {
      await onSalvar(paraNovoFornecedor(valores));
    } catch (err) {
      console.error("Erro ao salvar fornecedor:", err);
      setErro(mensagemDeErro(err));
    }
  }

  return (
    <MoldeFormulario
      em="janela"
      largura="3xl"
      titulo={fornecedorExistente ? "Editar fornecedor" : "Novo fornecedor"}
      rotuloDoEnviar={fornecedorExistente ? "Salvar alterações" : "Salvar fornecedor"}
      aoEnviar={handleSubmit(aoSubmeter)}
      aoCancelar={onCancelar}
      erro={erro}
    >
      <SecaoDoFormulario titulo="Dados do fornecedor">
        <CampoDoMolde rotulo="Nome / Razão social" obrigatorio largura="inteira" erro={errors.nome?.message}>
          {(campo) => <input {...campo} type="text" {...register("nome")} />}
        </CampoDoMolde>
        <CampoDoMolde rotulo="CNPJ">
          {(campo) => <input {...campo} type="text" {...register("cnpj")} />}
        </CampoDoMolde>
        <CampoDoMolde rotulo="Telefone">
          {(campo) => <input {...campo} type="text" {...register("telefone")} />}
        </CampoDoMolde>
        <CampoDoMolde rotulo="E-mail" largura="inteira" erro={errors.email?.message}>
          {(campo) => <input {...campo} type="email" {...register("email")} />}
        </CampoDoMolde>
      </SecaoDoFormulario>

      <SecaoDoFormulario titulo="Compras">
        <CampoDoMolde
          rotulo="Prazo de entrega (dias)"
          ajuda="Vazio = o prazo medido nos pedidos; sem medido, o padrão da loja."
          erro={errors.prazo_entrega_dias?.message}
        >
          {(campo) => <input {...campo} type="number" min="0" max="365" step="1" {...register("prazo_entrega_dias")} />}
        </CampoDoMolde>
        <CampoDoMolde
          rotulo="Pedido mínimo (R$)"
          ajuda="O Comprar avisa quanto falta."
          erro={errors.pedido_minimo?.message}
        >
          {(campo) => <input {...campo} type="number" min="0" step="0.01" {...register("pedido_minimo")} />}
        </CampoDoMolde>
      </SecaoDoFormulario>

      <SecaoDoFormulario titulo="Endereço">
        <CampoDoMolde rotulo="CEP" ajuda="Ao sair do campo, a rua, o bairro e a cidade vêm sozinhos.">
          {(campo) => (
            <input
              {...campo}
              type="text"
              {...cepField}
              onBlur={(e) => {
                cepField.onBlur(e);
                void aoSairDoCep(e.target.value);
              }}
            />
          )}
        </CampoDoMolde>
        <CampoDoMolde rotulo="Rua">
          {(campo) => <input {...campo} type="text" {...register("rua")} />}
        </CampoDoMolde>
        <CampoDoMolde rotulo="Número">
          {(campo) => <input {...campo} type="text" {...register("numero")} />}
        </CampoDoMolde>
        <CampoDoMolde rotulo="Bairro">
          {(campo) => <input {...campo} type="text" {...register("bairro")} />}
        </CampoDoMolde>
        <CampoDoMolde rotulo="Cidade">
          {(campo) => <input {...campo} type="text" {...register("cidade")} />}
        </CampoDoMolde>
        <CampoDoMolde rotulo="UF">
          {(campo) => (
            <input
              {...campo}
              type="text"
              maxLength={2}
              {...ufField}
              onChange={(e) => {
                e.target.value = e.target.value.toUpperCase();
                void ufField.onChange(e);
              }}
            />
          )}
        </CampoDoMolde>
      </SecaoDoFormulario>
    </MoldeFormulario>
  );
}
