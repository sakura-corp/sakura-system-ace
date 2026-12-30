import type { ReactNode } from "react";
import { useConexao } from "@/hooks/useConexao";
import { usePodeGravar } from "@/hooks/usePodeGravar";

/**
 * Em volta dos campos de uma tela ou folha. Sem conexão, nenhum deles aceita
 * digitação, e o que já estava escrito continua lá. Quem é "Só consulta" também
 * não digita, menos com `grava={false}`, que é o da busca e dos filtros.
 * Só os campos: a `Folha` fica de fora, senão até o X dela desliga.
 */
export function Campos({ grava = true, children }: { grava?: boolean; children: ReactNode }) {
  const { semConexao } = useConexao();
  const podeGravar = usePodeGravar();
  return (
    <fieldset disabled={semConexao || (grava && !podeGravar)} className="min-w-0 space-y-3">
      {children}
    </fieldset>
  );
}
