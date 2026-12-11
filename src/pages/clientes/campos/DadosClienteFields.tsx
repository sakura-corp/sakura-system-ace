import { TriangleAlert } from "lucide-react";
import type { FieldErrors, UseFormRegister } from "react-hook-form";
import type { ClienteFormValues } from "@/schemas/cliente";
import type { TipoPessoa } from "@/types/cliente";
import { CampoOrigem } from "@/components/CampoOrigem";
import { Campo, inputClasse, Secao } from "./FormCompartilhado";

export function DadosClienteFields({
  register,
  errors,
  tipoPessoa,
  avisoDocumento,
}: {
  register: UseFormRegister<ClienteFormValues>;
  errors: FieldErrors<ClienteFormValues>;
  tipoPessoa: TipoPessoa;
  /** Documento errado que já veio do banco: avisa, sem travar o salvar (#1296). */
  avisoDocumento?: string | null;
}) {
  return (
    <Secao>
      <div className="mb-4 flex gap-4">
        <label className="flex items-center gap-2 text-corpo">
          <input
            type="radio"
            value="fisica"
            {...register("tipo_pessoa")}
            className="h-4 w-4"
          />
          <span className="text-texto-2">Pessoa física</span>
        </label>
        <label className="flex items-center gap-2 text-corpo">
          <input
            type="radio"
            value="juridica"
            {...register("tipo_pessoa")}
            className="h-4 w-4"
          />
          <span className="text-texto-2">Pessoa jurídica</span>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Campo
          label={tipoPessoa === "juridica" ? "Razão social" : "Nome completo"}
          obrigatorio
          erro={errors.nome?.message}
        >
          <input
            type="text"
            {...register("nome")}
            aria-invalid={errors.nome ? "true" : undefined}
            className={inputClasse}
          />
        </Campo>
        <Campo label={tipoPessoa === "juridica" ? "CNPJ" : "CPF"} erro={errors.cpf_cnpj?.message}>
          <input
            type="text"
            {...register("cpf_cnpj")}
            aria-invalid={errors.cpf_cnpj ? "true" : undefined}
            className={inputClasse}
          />
          {!errors.cpf_cnpj && avisoDocumento && (
            <span role="status" className="flex items-center gap-1.5 text-rotulo text-atencao">
              <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
              {avisoDocumento}
            </span>
          )}
        </Campo>
        <Campo label="Telefone">
          <input type="text" {...register("telefone")} className={inputClasse} />
        </Campo>
        <Campo label="E-mail">
          <input type="email" {...register("email")} className={inputClasse} />
        </Campo>
        <Campo label="Data de nascimento">
          <input type="date" {...register("data_nascimento")} className={inputClasse} />
        </Campo>
        <CampoOrigem
          registroOrigem={register("origem")}
          registroDetalhe={register("origem_detalhe")}
        />
      </div>
      <label className="mt-4 flex items-center gap-2 text-corpo">
        <input
          type="checkbox"
          {...register("nao_avisar")}
          className="h-4 w-4 rounded border-borda-campo text-acao focus:ring-acao"
        />
        <span className="text-texto/80">Não mandar lembrete pra este cliente</span>
      </label>
      <p className="mt-1 text-rotulo text-texto-2">
        Ele não aparece na lista de Retornos nem na de clientes que sumiram.
      </p>
    </Secao>
  );
}
