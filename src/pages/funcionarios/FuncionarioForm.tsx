import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { AvisoRascunho } from "@/components/AvisoRascunho";
import { MoldeFormulario } from "@/components/molde/MoldeFormulario";
import { useRascunho } from "@/hooks/useRascunhoFormulario";
import { ehErroDeRede, mensagemDeErro } from "@/lib/errors";
import {
  funcionarioFormSchema,
  paraFilhosPreenchidos,
  paraNovoFuncionario,
  paraValoresFormulario,
  type FuncionarioFormValues,
} from "@/schemas/funcionario";
import type { Funcionario, NovoFuncionario, NovoFuncionarioFilho } from "@/types/funcionario";
import { CargoAdmissaoFields } from "./campos/CargoAdmissaoFields";
import { ConjugeFields } from "./campos/ConjugeFields";
import { ContatoFields } from "./campos/ContatoFields";
import { DocumentosFields } from "./campos/DocumentosFields";
import { EnderecoFields } from "./campos/EnderecoFields";
import { FiliacaoFields } from "./campos/FiliacaoFields";
import { FilhosFields } from "./campos/FilhosFields";
import { IdentificacaoFields } from "./campos/IdentificacaoFields";

interface FuncionarioFormProps {
  funcionarioExistente?: Funcionario;
  onSalvar: (funcionario: NovoFuncionario, filhos: NovoFuncionarioFilho[]) => Promise<void>;
  onCancelar: () => void;
}

/** Uma parte da ficha: o título e, embaixo, os grupos de campos de sempre. */
function ParteDaFicha({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-5 border-t border-linha pt-6 first-of-type:border-t-0 first-of-type:pt-0">
      <h3 id={id} className="text-subtitulo font-semibold text-texto">
        {titulo}
      </h3>
      {children}
    </section>
  );
}

/**
 * A ficha do funcionário, numa janela (#1099, molde de formulário da #1134).
 * Antes eram 2 abas ("Dados gerais" e "Família") dentro das 2 abas da página;
 * agora é uma janela só, com as duas partes uma embaixo da outra. Nenhum campo
 * saiu: só deixaram de ficar escondidos atrás de uma aba (e o erro do nome não
 * some mais numa aba que não está à vista).
 */
export function FuncionarioForm({
  funcionarioExistente,
  onSalvar,
  onCancelar,
}: FuncionarioFormProps) {
  const editando = Boolean(funcionarioExistente);
  const [erro, setErro] = useState<string | undefined>();

  const {
    register,
    control,
    watch,
    setValue,
    reset,
    handleSubmit,
    formState: { errors },
  } = useForm<FuncionarioFormValues>({
    resolver: zodResolver(funcionarioFormSchema),
    defaultValues: paraValoresFormulario(funcionarioExistente),
  });

  const rascunho = useRascunho(
    `rascunho-funcionario-${funcionarioExistente?.id ?? "novo"}`,
    watch,
    reset,
  );

  async function aoSubmeter(valores: FuncionarioFormValues) {
    setErro(undefined);
    try {
      await onSalvar(paraNovoFuncionario(valores), paraFilhosPreenchidos(valores.filhos));
      rascunho.limpar();
    } catch (err) {
      console.error("Erro ao salvar funcionário:", err);
      // Sem rede: o que foi digitado vai pro rascunho na hora, não só aos 30 s.
      if (ehErroDeRede(err)) rascunho.salvarAgora();
      setErro(mensagemDeErro(err));
    }
  }

  return (
    <MoldeFormulario
      em="janela"
      largura="4xl"
      titulo={editando ? `Editar dados de ${funcionarioExistente?.nome}` : "Novo funcionário"}
      rotuloDoEnviar="Salvar funcionário"
      aoEnviar={handleSubmit(aoSubmeter)}
      aoCancelar={onCancelar}
      erro={erro}
    >
      {rascunho.rascunho && (
        <AvisoRascunho
          descricao="deste funcionário"
          onRestaurar={rascunho.restaurar}
          onDescartar={rascunho.descartar}
        />
      )}

      {funcionarioExistente?.operador_id && (
        <p className="rounded-xl bg-poco px-4 py-2.5 text-rotulo text-texto-2">
          Também é operador do sistema (login @{funcionarioExistente.operador?.usuario}) — nome e
          status ativo/inativo desse cadastro seguem o que estiver em Configurações →
          Operadores.
        </p>
      )}

      <div className="space-y-8">
        <ParteDaFicha titulo="Dados gerais">
          <IdentificacaoFields register={register} errors={errors} />
          <DocumentosFields register={register} />
          <EnderecoFields register={register} setValue={setValue} />
          <ContatoFields register={register} />
          <CargoAdmissaoFields register={register} />
        </ParteDaFicha>

        <ParteDaFicha titulo="Família">
          <FiliacaoFields register={register} />
          <ConjugeFields register={register} />
          <FilhosFields control={control} register={register} />
        </ParteDaFicha>
      </div>
    </MoldeFormulario>
  );
}
