import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { AvisoDeCerto, AvisoDeErro } from "@/components/Aviso";
import { Botao } from "@/components/Botao";
import { mensagemDeErro } from "@/lib/errors";
import { carregarReposicaoDaPeca, salvarReposicaoDaPeca } from "@/lib/configuracaoEstoque";
import {
  paraReposicaoDaPeca,
  paraValoresDaReposicao,
  reposicaoFormSchema,
  type ReposicaoFormValues,
} from "@/schemas/reposicaoDaPeca";
import { formatarQuantidade } from "@/schemas/quantidade";
import type { ReposicaoDaPeca as Reposicao } from "@/types/configuracaoEstoque";
import type { Peca } from "@/types/peca";
import { Campo, inputClasse } from "./campos/FormCompartilhado";

type Carga = { lojaId: string; ajuste: Reposicao | null } | { lojaId: string; erro: string };

/**
 * O bloco "Reposição" do perfil da peça (#1111): o ajuste da peça NESTA loja.
 * Cada loja tem o seu (a peça é a mesma, o ajuste não): trocar de loja
 * recarrega, e o que se grava aqui não aparece na outra.
 *
 *   embalagem (compra vem em múltiplos disto) · não repor · máximo · mínimo da loja
 *
 * Vazio = sem ajuste (o mínimo vazio vale o do cadastro da peça). A conta que
 * usa isto mora em `montarSugestaoCompra` (src/schemas/estoque.ts).
 */
export function ReposicaoDaPeca({ peca, lojaId }: { peca: Peca; lojaId: string }) {
  const [carga, setCarga] = useState<Carga | null>(null);

  useEffect(() => {
    let cancelado = false;
    setCarga(null);
    carregarReposicaoDaPeca(peca.id, lojaId).then(
      (ajuste) => {
        if (!cancelado) setCarga({ lojaId, ajuste });
      },
      (err) => {
        console.error("Erro ao carregar a reposição da peça:", err);
        if (!cancelado) setCarga({ lojaId, erro: mensagemDeErro(err) });
      },
    );
    return () => {
      cancelado = true;
    };
  }, [peca.id, lojaId]);

  const pronta = carga && carga.lojaId === lojaId ? carga : null;

  return (
    <section aria-labelledby="reposicao-da-peca" className="sakura-card min-w-0 space-y-4 p-4">
      <div>
        <h2 id="reposicao-da-peca" className="font-titulo text-corpo font-semibold text-texto">
          Reposição
        </h2>
        <p className="text-rotulo text-texto-2">
          Como esta loja compra esta peça. Cada loja tem o seu ajuste.
        </p>
      </div>
      {!pronta ? (
        <p className="text-corpo text-texto-2">Carregando...</p>
      ) : "erro" in pronta ? (
        <AvisoDeErro>{pronta.erro}</AvisoDeErro>
      ) : (
        <FormularioDaReposicao key={lojaId} peca={peca} lojaId={lojaId} ajuste={pronta.ajuste} />
      )}
    </section>
  );
}

function FormularioDaReposicao({ peca, lojaId, ajuste }: { peca: Peca; lojaId: string; ajuste: Reposicao | null }) {
  const [erro, setErro] = useState<string | null>(null);
  const [salvou, setSalvou] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ReposicaoFormValues>({
    resolver: zodResolver(reposicaoFormSchema),
    defaultValues: paraValoresDaReposicao(ajuste),
  });

  async function salvar(valores: ReposicaoFormValues) {
    setErro(null);
    setSalvou(false);
    try {
      await salvarReposicaoDaPeca(paraReposicaoDaPeca(valores, peca.id, lojaId));
      setSalvou(true);
    } catch (err) {
      console.error("Erro ao salvar a reposição da peça:", err);
      setErro(mensagemDeErro(err));
    }
  }

  const minimoDaPeca = peca.estoque_minimo === null ? "sem mínimo" : formatarQuantidade(Number(peca.estoque_minimo));
  const unidade = peca.unidade ? ` (${peca.unidade})` : "";

  // Sem <form>: o perfil não tem formulário na tela até alguém clicar em Editar.
  return (
    <div className="space-y-4">
      {erro && <AvisoDeErro>{erro}</AvisoDeErro>}
      {salvou && <AvisoDeCerto>Reposição salva.</AvisoDeCerto>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Campo label={`Embalagem / múltiplo${unidade}`} erro={errors.multiplo?.message}>
            <input type="number" min="0" step="any" inputMode="decimal" {...register("multiplo")} className={inputClasse} />
          </Campo>
          <p className="text-rotulo text-texto-2">
            A compra arredonda pra cima: caixa de 12, sugestão 7 vira 12. Aceita fração (0,5). Vazio = sem embalagem.
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Campo label="Máximo desta loja" erro={errors.maximo?.message}>
            <input type="number" min="0" step="any" inputMode="decimal" {...register("maximo")} className={inputClasse} />
          </Campo>
          <p className="text-rotulo text-texto-2">O teto: a sugestão não passa disto. Vazio = sem teto.</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Campo label="Mínimo desta loja" erro={errors.minimo?.message}>
            <input type="number" min="0" step="any" inputMode="decimal" {...register("minimo")} className={inputClasse} />
          </Campo>
          <p className="text-rotulo text-texto-2">Vazio = o mínimo do cadastro da peça, {minimoDaPeca}.</p>
        </div>
      </div>
      <label className="flex items-center gap-2 text-corpo">
        <input type="checkbox" {...register("nao_repor")} />
        Não repor
        <span className="text-rotulo text-texto-2">: sai da sugestão de compra; continua vendendo.</span>
      </label>
      <Botao grava variante="secundario" ocupado={isSubmitting} onClick={() => void handleSubmit(salvar)()}>
        Salvar reposição
      </Botao>
    </div>
  );
}
