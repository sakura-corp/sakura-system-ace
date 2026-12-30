const RISCO = "rounded-md bg-texto/[0.08]";

function Cartao() {
  return (
    <div data-esqueleto className="sakura-card space-y-3 p-4">
      <div className={`h-6 w-2/5 ${RISCO}`} />
      <div className={`h-4 w-4/5 ${RISCO}`} />
      <div className={`h-4 w-3/5 ${RISCO}`} />
    </div>
  );
}

function Numero() {
  return (
    <div data-esqueleto className="sakura-card space-y-3 p-4">
      <div className={`h-4 w-4/5 ${RISCO}`} />
      <div className={`h-7 w-3/5 ${RISCO}`} />
    </div>
  );
}

/** `inicio`: os números em dupla. `detalhe`: a placa e os cartões. `lista`: só cartões. */
export type FormatoDoEsqueleto = "lista" | "inicio" | "detalhe";

/**
 * O lugar do conteúdo enquanto a tela carrega, no formato dela. Parado de
 * propósito: nada pisca nem fica em laço (regras do visual, seção 8).
 */
export function Esqueleto({ quantos = 3, formato = "lista" }: { quantos?: number; formato?: FormatoDoEsqueleto }) {
  return (
    <div role="status">
      <span className="sr-only">Carregando...</span>
      <div aria-hidden="true" className="space-y-3">
        {formato === "inicio" ? (
          <div className="grid grid-cols-2 gap-3">
            {Array.from({ length: 4 }, (_, i) => (
              <Numero key={i} />
            ))}
          </div>
        ) : (
          <>
            {formato === "detalhe" && <div className={`h-12 w-1/2 ${RISCO}`} />}
            {Array.from({ length: quantos }, (_, i) => (
              <Cartao key={i} />
            ))}
          </>
        )}
      </div>
    </div>
  );
}
