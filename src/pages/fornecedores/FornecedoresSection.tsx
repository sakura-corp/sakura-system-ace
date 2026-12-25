import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { mensagemDeErro } from "@/lib/errors";
import {
  atualizarFornecedor,
  atualizarStatusFornecedor,
  criarFornecedor,
  excluirFornecedor,
} from "@/lib/fornecedores";
import { fornecedorCasaComBusca } from "@/schemas/perfilFornecedor";
import type { DadosDoFornecedor } from "@/schemas/fornecedor";
import type { Fornecedor } from "@/types/fornecedor";
import { cidadeEUf, frasePorQueNaoExcluiu } from "./contatoDoFornecedor";
import { FornecedorForm } from "./FornecedorForm";
import { Botao } from "@/components/Botao";
import { Selo } from "@/components/Selo";
import { AvisoDeErro } from "@/components/Aviso";
import { useConfirmar } from "@/components/JanelaDeConfirmar";
import { LinhaDeLista } from "@/components/molde/LinhaDeLista";
import { MoldeLista } from "@/components/molde/MoldeLista";

interface FornecedoresSectionProps {
  fornecedores: Fornecedor[];
  /** Clicar no nome abre o perfil do fornecedor (#1098). */
  aoAbrir: (fornecedor: Fornecedor) => void;
  /**
   * A busca mora na página, não aqui: abrir o perfil tira esta lista da tela,
   * e voltar tem de trazer o que a pessoa tinha digitado (revisão do #1228).
   */
  busca: string;
  aoBuscar: (busca: string) => void;
  onRecarregar: () => Promise<void>;
}


/**
 * A lista de fornecedores no molde de lista (#1098): busca em cima, o nome em
 * cima e o contato embaixo, clicar no nome abre o perfil, e o resto (editar,
 * inativar, excluir) fica no "⋯". O formulário abre em janela.
 */
export function FornecedoresSection({
  fornecedores,
  aoAbrir,
  busca,
  aoBuscar,
  onRecarregar,
}: FornecedoresSectionProps) {
  const [erro, setErro] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<"novo" | Fornecedor | null>(null);
  const { confirmar, janela } = useConfirmar();

  const achados = useMemo(
    () => fornecedores.filter((f) => fornecedorCasaComBusca(f, busca)),
    [fornecedores, busca],
  );

  async function handleSalvar(fornecedor: DadosDoFornecedor) {
    if (formulario && formulario !== "novo") {
      await atualizarFornecedor(formulario.id, fornecedor);
    } else {
      // Editar não mexe no ativo (é o Inativar/Reativar); o novo nasce ativo.
      await criarFornecedor({ ...fornecedor, ativo: true });
    }
    setFormulario(null);
    await onRecarregar();
  }

  async function handleExcluir(fornecedor: Fornecedor) {
    const sim = await confirmar({
      acao: "Excluir o fornecedor",
      item: fornecedor.nome,
      explicacao: "Ele sai do cadastro. Isso não tem volta: se só parou de comprar dele, prefira Inativar.",
      botao: "Excluir fornecedor",
    });
    if (!sim) return;
    setErro(null);
    try {
      await excluirFornecedor(fornecedor.id);
      await onRecarregar();
    } catch (err) {
      console.error("Erro ao excluir fornecedor:", err);
      setErro(frasePorQueNaoExcluiu(mensagemDeErro(err)));
    }
  }

  async function handleAlternarStatus(fornecedor: Fornecedor) {
    setErro(null);
    try {
      await atualizarStatusFornecedor(fornecedor.id, !fornecedor.ativo);
      await onRecarregar();
    } catch (err) {
      console.error("Erro ao atualizar status do fornecedor:", err);
      setErro(mensagemDeErro(err));
    }
  }

  function linhaDoFornecedor(fornecedor: Fornecedor) {
    const contato = [fornecedor.telefone, fornecedor.cnpj, cidadeEUf(fornecedor)].filter(
      (parte): parte is string => !!parte,
    );
    return (
      <LinhaDeLista
        nome={fornecedor.nome}
        descricao={`o fornecedor ${fornecedor.nome}`}
        detalhe={
          <>
            {!fornecedor.ativo && (
              <span className="mr-2 inline-flex align-middle">
                <Selo tipo="neutro" palavra="Inativo" />
              </span>
            )}
            {contato.length > 0 ? contato.join(" · ") : "sem contato cadastrado"}
          </>
        }
        aoAbrir={() => aoAbrir(fornecedor)}
        mais={[
          { rotulo: "Editar", aoClicar: () => setFormulario(fornecedor) },
          {
            rotulo: fornecedor.ativo ? "Inativar" : "Reativar",
            aoClicar: () => void handleAlternarStatus(fornecedor),
            grava: true,
          },
          { rotulo: "Excluir fornecedor", grava: true, perigosa: true, aoClicar: () => void handleExcluir(fornecedor) },
        ]}
      />
    );
  }

  return (
    <div className="space-y-6">
      {janela}
      {fornecedores.length > 0 && (
        <div className="flex justify-end">
          <Botao grava variante="principal" tamanho="grande" icone={<Plus />} onClick={() => setFormulario("novo")}>
            Novo fornecedor
          </Botao>
        </div>
      )}

      {erro && <AvisoDeErro>{erro}</AvisoDeErro>}

      <MoldeLista
        rotulo="Fornecedores"
        estado="pronto"
        itens={achados}
        chave={(f) => f.id}
        linha={linhaDoFornecedor}
        limite={50}
        busca={
          fornecedores.length > 0
            ? {
                valor: busca,
                aoMudar: aoBuscar,
                rotulo: "Buscar fornecedor",
                dica: "Buscar fornecedor por nome, CNPJ, telefone ou cidade…",
              }
            : undefined
        }
        vazio={{
          frase: "Nenhum fornecedor cadastrado ainda.",
          acao: { rotulo: "Novo fornecedor", grava: true, aoClicar: () => setFormulario("novo") },
        }}
      />

      {formulario && (
        // key: o formulário de um fornecedor não pode herdar os valores do
        // anterior (defaultValues só valem na montagem; #969).
        <FornecedorForm
          key={formulario === "novo" ? "novo" : formulario.id}
          fornecedorExistente={formulario === "novo" ? undefined : formulario}
          onSalvar={handleSalvar}
          onCancelar={() => setFormulario(null)}
        />
      )}
    </div>
  );
}
