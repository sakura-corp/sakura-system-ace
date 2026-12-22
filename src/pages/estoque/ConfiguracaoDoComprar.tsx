import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import { AvisoDeErro } from "@/components/Aviso";
import { Botao } from "@/components/Botao";
import { Modal } from "@/components/Modal";
import { mensagemDeErro } from "@/lib/errors";
import { carregarConfiguracaoDaLoja, salvarConfiguracaoDaLoja } from "@/lib/configuracaoEstoque";
import {
  camposParaGravar,
  configuracaoEstoqueSchema,
  NUMEROS_DA_ENGRENAGEM,
  valoresDaEngrenagem,
  type ValoresDaEngrenagem,
} from "@/schemas/configuracaoEstoque";

/**
 * A engrenagem do Comprar (#1111): os 7 números do estoquista que a loja pode
 * trocar. Campo vazio = vale o padrão (aparece no campo e na linha "Padrão").
 * A conta é de src/schemas/estoque.ts (`regrasDaLoja`); aqui só se lê e se grava.
 */
interface Props {
  lojaId: string;
  /** Depois de gravar: recarrega o Comprar. Devolve `false` se a lista nova não chegou. */
  aoSalvar: () => Promise<boolean>;
  aoFechar: () => void;
}

export function ConfiguracaoDoComprar({ lojaId, aoSalvar, aoFechar }: Props) {
  const idDoForm = `ajustes-comprar-${useId()}`;
  const [iniciais, setIniciais] = useState<ValoresDaEngrenagem | null>(null);
  const [erroDeLeitura, setErroDeLeitura] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let vivo = true;
    carregarConfiguracaoDaLoja(lojaId)
      .then((config) => vivo && setIniciais(valoresDaEngrenagem(config)))
      .catch((err) => {
        if (!vivo) return;
        console.error("Erro ao ler os ajustes do Comprar:", err);
        setErroDeLeitura(mensagemDeErro(err));
      });
    return () => {
      vivo = false;
    };
  }, [lojaId]);

  function fecharSeLivre() {
    if (!ocupado) aoFechar();
  }

  return (
    <Modal
      titulo="Ajustes do Comprar"
      descricao="Os números que a conta usa nesta loja. Deixe vazio pra valer o padrão."
      onFechar={fecharSeLivre}
      rodape={
        <>
          <Botao variante="fantasma" onClick={fecharSeLivre} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao variante="principal" type="submit" form={idDoForm} ocupado={ocupado} disabled={!iniciais}>
            {ocupado ? "Salvando..." : "Salvar"}
          </Botao>
        </>
      }
    >
      {erroDeLeitura ? (
        <AvisoDeErro>Não deu pra ler os ajustes desta loja: {erroDeLeitura}</AvisoDeErro>
      ) : !iniciais ? (
        <p className="text-corpo text-texto-2">Carregando...</p>
      ) : (
        <FormularioDosAjustes
          idDoForm={idDoForm}
          lojaId={lojaId}
          iniciais={iniciais}
          aoSalvar={aoSalvar}
          aoFechar={aoFechar}
          aoOcupar={setOcupado}
        />
      )}
    </Modal>
  );
}

function FormularioDosAjustes({
  idDoForm,
  lojaId,
  iniciais,
  aoSalvar,
  aoFechar,
  aoOcupar,
}: {
  idDoForm: string;
  lojaId: string;
  iniciais: ValoresDaEngrenagem;
  aoSalvar: () => Promise<boolean>;
  aoFechar: () => void;
  aoOcupar: (ocupado: boolean) => void;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<ValoresDaEngrenagem>({
    resolver: zodResolver(configuracaoEstoqueSchema),
    defaultValues: iniciais,
  });

  async function salvar(valores: ValoresDaEngrenagem) {
    setErro(null);
    aoOcupar(true);
    try {
      await salvarConfiguracaoDaLoja(lojaId, camposParaGravar(valores));
    } catch (err) {
      console.error("Erro ao gravar os ajustes do Comprar:", err);
      setErro(mensagemDeErro(err));
      aoOcupar(false);
      return;
    }
    const atualizou = await aoSalvar();
    aoOcupar(false);
    if (atualizou) aoFechar();
    else
      setErro("Os ajustes foram salvos, mas não deu pra atualizar a lista. Feche e abra o Comprar de novo.");
  }

  return (
    <form id={idDoForm} onSubmit={handleSubmit(salvar)} noValidate className="space-y-5">
      {erro && <AvisoDeErro>{erro}</AvisoDeErro>}
      {NUMEROS_DA_ENGRENAGEM.map((numero) => (
        <fieldset key={numero.id} className="min-w-0 space-y-2">
          <legend className="font-titulo text-corpo font-semibold text-texto">{numero.titulo}</legend>
          <p className="text-rotulo text-texto-2">{numero.ajuda}</p>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            {numero.campos.map((campo) => (
              <div key={campo.chave} className="min-w-0">
                <label className="sakura-rotulo">
                  {numero.campos.length > 1 ? campo.rotulo : <span className="sr-only">{campo.rotulo}</span>}
                  <span className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder={String(campo.padrao)}
                      aria-invalid={errors[campo.chave] ? true : undefined}
                      {...register(campo.chave)}
                      className="sakura-campo w-24 text-right tabular-nums"
                    />
                    <span className="text-rotulo font-normal text-texto-2">{numero.unidade}</span>
                  </span>
                </label>
                {errors[campo.chave] && (
                  <span role="alert" className="text-rotulo text-perigo">
                    {errors[campo.chave]?.message}
                  </span>
                )}
              </div>
            ))}
            <p className="text-rotulo text-texto-2">
              Padrão: {numero.campos.map((c) => c.padrao).join(" / ")} {numero.unidade}
            </p>
            <Botao
              tamanho="pequeno"
              variante="fantasma"
              aria-label={`Voltar ao padrão: ${numero.titulo.toLowerCase()}`}
              onClick={() => {
                for (const campo of numero.campos) setValue(campo.chave, "", { shouldValidate: true });
              }}
            >
              Voltar ao padrão
            </Botao>
          </div>
        </fieldset>
      ))}
    </form>
  );
}
