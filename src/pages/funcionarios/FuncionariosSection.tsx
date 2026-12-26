import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { mensagemDeErro } from "@/lib/errors";
import { atualizarFuncionario, criarFuncionario } from "@/lib/funcionarios";
import type { Funcionario, NovoFuncionario, NovoFuncionarioFilho } from "@/types/funcionario";
import { AvisoDeErro } from "@/components/Aviso";
import { Botao } from "@/components/Botao";
import { LinhaDeLista } from "@/components/molde/LinhaDeLista";
import { MoldeLista } from "@/components/molde/MoldeLista";
import { Selo } from "@/components/Selo";
import { FuncionarioForm } from "./FuncionarioForm";

interface FuncionariosSectionProps {
  funcionarios: Funcionario[];
  lojaId: string;
  /** Clicar no nome abre o perfil do funcionário (#1099). */
  aoAbrir: (funcionario: Funcionario) => void;
  /** A busca mora na página: voltar do perfil traz o que foi digitado. */
  busca: string;
  aoBuscar: (busca: string) => void;
  onRecarregar: () => Promise<void>;
}

/** Sem acento e sem maiúscula: "joao" acha "João". */
function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function funcionarioCasaComBusca(funcionario: Funcionario, busca: string): boolean {
  const termo = normalizar(busca.trim());
  if (!termo) return true;
  return [funcionario.nome, funcionario.cargo, funcionario.operador?.usuario, funcionario.celular, funcionario.telefone]
    .filter((parte): parte is string => !!parte)
    .some((parte) => normalizar(parte).includes(termo));
}

/**
 * A lista de funcionários no molde de lista (#1099): busca em cima, o nome em
 * cima e o cargo embaixo, clicar no nome abre o perfil, e o resto (editar os
 * dados, inativar) fica no "⋯". A ficha abre em janela.
 */
export function FuncionariosSection({
  funcionarios,
  lojaId,
  aoAbrir,
  busca,
  aoBuscar,
  onRecarregar,
}: FuncionariosSectionProps) {
  const [erro, setErro] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<"novo" | Funcionario | null>(null);

  const achados = useMemo(
    () => funcionarios.filter((f) => funcionarioCasaComBusca(f, busca)),
    [funcionarios, busca],
  );

  async function handleSalvar(funcionario: NovoFuncionario, filhos: NovoFuncionarioFilho[]) {
    if (formulario && formulario !== "novo") {
      await atualizarFuncionario(formulario.id, funcionario, filhos);
    } else {
      await criarFuncionario(funcionario, lojaId, filhos);
    }
    setFormulario(null);
    await onRecarregar();
  }

  async function handleAlternarStatus(funcionario: Funcionario) {
    setErro(null);
    try {
      await atualizarFuncionario(funcionario.id, { ativo: !funcionario.ativo });
      await onRecarregar();
    } catch (err) {
      console.error("Erro ao atualizar status do funcionário:", err);
      setErro(mensagemDeErro(err));
    }
  }

  function linhaDoFuncionario(funcionario: Funcionario) {
    const partes = [
      funcionario.cargo,
      funcionario.operador?.usuario ? `login @${funcionario.operador.usuario}` : null,
      funcionario.celular || funcionario.telefone,
    ].filter((parte): parte is string => !!parte);
    return (
      <LinhaDeLista
        nome={funcionario.nome}
        descricao={`o funcionário ${funcionario.nome}`}
        detalhe={
          <>
            {!funcionario.ativo && (
              <span className="mr-2 inline-flex align-middle">
                <Selo tipo="neutro" palavra="Inativo" />
              </span>
            )}
            {partes.length > 0 ? partes.join(" · ") : "sem cargo cadastrado"}
          </>
        }
        aoAbrir={() => aoAbrir(funcionario)}
        mais={[
          { rotulo: "Editar dados", aoClicar: () => setFormulario(funcionario) },
          {
            rotulo: funcionario.ativo ? "Inativar" : "Reativar",
            aoClicar: () => void handleAlternarStatus(funcionario),
            grava: true,
          },
        ]}
      />
    );
  }

  return (
    <div className="space-y-6">
      {funcionarios.length > 0 && (
        <div className="flex justify-end">
          <Botao grava variante="principal" tamanho="grande" icone={<Plus />} onClick={() => setFormulario("novo")}>
            Novo funcionário
          </Botao>
        </div>
      )}

      {erro && <AvisoDeErro>{erro}</AvisoDeErro>}

      <MoldeLista
        rotulo="Funcionários"
        estado="pronto"
        itens={achados}
        chave={(f) => f.id}
        linha={linhaDoFuncionario}
        limite={50}
        busca={
          funcionarios.length > 0
            ? {
                valor: busca,
                aoMudar: aoBuscar,
                rotulo: "Buscar funcionário",
                dica: "Buscar funcionário por nome, cargo, login ou telefone…",
              }
            : undefined
        }
        vazio={{
          frase: "Nenhum funcionário cadastrado ainda.",
          acao: { rotulo: "Novo funcionário", grava: true, aoClicar: () => setFormulario("novo") },
        }}
      />

      {formulario && (
        // key: a ficha de um funcionário não herda os valores do anterior
        // (defaultValues só valem na montagem; #969).
        <FuncionarioForm
          key={formulario === "novo" ? "novo" : formulario.id}
          funcionarioExistente={formulario === "novo" ? undefined : formulario}
          onSalvar={handleSalvar}
          onCancelar={() => setFormulario(null)}
        />
      )}
    </div>
  );
}
