import type { UseFormRegister, UseFormSetValue, UseFormWatch } from "react-hook-form";
import {
  margemAPartirDoPreco,
  precoAbaixoDoCusto,
  precoAPartirDaMargem,
  type PecaFormValues,
} from "@/schemas/peca";
import { AvisoDeAtencao } from "@/components/Aviso";
import { TEXTO_CUSTO_ESCONDIDO } from "@/types/operador";
import { Campo, inputClasse, Secao } from "./FormCompartilhado";

export function PrecosFields({
  register,
  watch,
  setValue,
  editando = false,
  custoEscondido = false,
}: {
  register: UseFormRegister<PecaFormValues>;
  watch: UseFormWatch<PecaFormValues>;
  setValue: UseFormSetValue<PecaFormValues>;
  editando?: boolean;
  /** Editando sem "Ver custo e lucro" (#1328): o campo nasce vazio e diz por quê. */
  custoEscondido?: boolean;
}) {
  const custo = register("preco_custo");
  const margem = register("margem");
  const precoVenda = register("preco_venda");

  // Erro de digitação em preço não dá erro em lugar nenhum: a peça só
  // passa a ser vendida com prejuízo, a cada venda, até alguém reparar no
  // relatório de lucratividade semanas depois. É AVISO, não trava — venda
  // abaixo do custo existe de verdade (queima de estoque parado), e barrar
  // seria decidir pelo dono da loja.
  const abaixoDoCusto = precoAbaixoDoCusto(watch("preco_custo"), watch("preco_venda"));

  return (
    <Secao titulo="Preços">
      <div className="grid grid-cols-2 gap-4">
        <Campo label="Aquisição (custo)">
          <input
            type="number"
            step="0.01"
            {...custo}
            disabled={custoEscondido}
            onChange={(e) => {
              custo.onChange(e);
              const novoPreco = precoAPartirDaMargem(e.target.value, watch("margem"));
              if (novoPreco !== null) setValue("preco_venda", novoPreco);
            }}
            className={inputClasse}
          />
        </Campo>
        <Campo label="Acréscimo sobre o custo %">
          <input
            type="number"
            step="0.1"
            {...margem}
            onChange={(e) => {
              margem.onChange(e);
              const novoPreco = precoAPartirDaMargem(watch("preco_custo"), e.target.value);
              if (novoPreco !== null) setValue("preco_venda", novoPreco);
            }}
            className={inputClasse}
          />
        </Campo>
        <Campo label="Preço final">
          <input
            type="number"
            step="0.01"
            {...precoVenda}
            onChange={(e) => {
              precoVenda.onChange(e);
              setValue("margem", margemAPartirDoPreco(watch("preco_custo"), e.target.value));
            }}
            className={inputClasse}
          />
        </Campo>
        {!editando && (
          <Campo label="Qtde. estoque inicial">
            <input
              type="number"
              step="0.01"
              {...register("quantidade_inicial")}
              className={inputClasse}
            />
          </Campo>
        )}
      </div>

      {custoEscondido && <p className="mt-3 text-rotulo text-texto-2">{TEXTO_CUSTO_ESCONDIDO}</p>}

      {/* O aviso fica FORA do bloco dos campos: faixa de aviso é clara, e
          `globals.css` força letra branca em todo input, então campo dentro
          dela nasce ilegível (PROJETO_STATUS.md, seção 6, item 47). */}
      {abaixoDoCusto && (
        <AvisoDeAtencao className="mt-3">
          Atenção: o preço final está <strong>abaixo do custo</strong> — cada venda desta peça dá
          prejuízo. Dá para salvar assim mesmo, se for de propósito.
        </AvisoDeAtencao>
      )}
    </Secao>
  );
}
