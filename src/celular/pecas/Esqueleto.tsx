/**
 * O lugar dos cartões enquanto a tela carrega. Parado de propósito: nada
 * pisca nem fica em laço (regras do visual, seção 8).
 */
export function Esqueleto({ quantos = 3 }: { quantos?: number }) {
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">Carregando...</span>
      {Array.from({ length: quantos }, (_, i) => (
        <div key={i} aria-hidden="true" data-esqueleto className="sakura-card space-y-3 p-4">
          <div className="h-6 w-2/5 rounded-md bg-texto/[0.08]" />
          <div className="h-4 w-4/5 rounded-md bg-texto/[0.08]" />
          <div className="h-4 w-3/5 rounded-md bg-texto/[0.08]" />
        </div>
      ))}
    </div>
  );
}
