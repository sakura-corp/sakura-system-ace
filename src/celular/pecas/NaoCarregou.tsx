import { Botao } from "@/components/Botao";

/** No lugar do conteúdo que não veio, com o "Tentar de novo" quando ele ajuda. */
export function NaoCarregou({ titulo, texto, aoTentar }: { titulo: string; texto: string; aoTentar?: () => void }) {
  return (
    <div role={aoTentar ? "alert" : "status"} data-nao-carregou className="sakura-card p-4 text-center">
      <p className="break-words text-corpo font-semibold text-texto">{titulo}</p>
      <p className="mt-1 break-words text-corpo text-texto-2">{texto}</p>
      {aoTentar && (
        <Botao tamanho="grande" onClick={aoTentar} className="mt-4">
          Tentar de novo
        </Botao>
      )}
    </div>
  );
}
