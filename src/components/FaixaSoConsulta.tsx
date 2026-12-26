import { usePodeGravar } from "@/hooks/usePodeGravar";
import { TEXTO_SO_CONSULTA } from "@/types/operador";
import { Aviso } from "./Aviso";

/** A faixa de quem é "Só consulta" (#1329): diz por que os botões estão desligados. */
export function FaixaSoConsulta() {
  if (usePodeGravar()) return null;
  return <Aviso tipo="info" className="mb-4">{TEXTO_SO_CONSULTA}</Aviso>;
}
