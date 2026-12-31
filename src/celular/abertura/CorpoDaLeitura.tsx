import type { ReactNode } from "react";
import { useConexao } from "@/hooks/useConexao";
import { Botao } from "@/components/Botao";
import { mensagemDeErro } from "@/lib/errors";
import { Esqueleto, NaoCarregou, SeloMovel, type FormatoDoEsqueleto } from "../pecas";
import type { Leitura } from "./useLeitura";

/** O miolo de uma tela que lê do banco: esqueleto, erro, "nunca foi aberta" ou o dado. */
export function CorpoDaLeitura<T>({
  leitura,
  esqueleto,
  nuncaAberta,
  children,
}: {
  leitura: Leitura<T>;
  esqueleto?: FormatoDoEsqueleto;
  /** A frase de sem conexão, com o nome da coisa: "Esta OS ainda não foi aberta neste celular." */
  nuncaAberta: string;
  children: (dado: T) => ReactNode;
}) {
  const { semConexao } = useConexao();
  switch (leitura.situacao) {
    case "carregando":
      return <Esqueleto formato={esqueleto} />;
    case "nunca_aberta":
      // Sem botão: o "Tentar de novo" já está na faixa de sem conexão da tela.
      return <NaoCarregou titulo={nuncaAberta} texto="Quando a conexão voltar, abre sozinho." />;
    case "erro":
      return (
        <NaoCarregou titulo="Não consegui carregar" texto={mensagemDeErro(leitura.erro)} aoTentar={leitura.tentar} />
      );
    case "pronta":
      return (
        <>
          {/* Selo, e não outra faixa. Sem conexão, quem avisa é a faixa da tela. */}
          {leitura.falhou && !semConexao && (
            <div className="flex flex-wrap items-center gap-2">
              <SeloMovel tipo="atencao" palavra="Não atualizou agora" />
              <Botao variante="fantasma" tamanho="grande" onClick={leitura.tentar}>
                Tentar de novo
              </Botao>
            </div>
          )}
          {children(leitura.dado)}
        </>
      );
  }
}
