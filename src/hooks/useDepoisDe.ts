import { useEffect, useState } from "react";

/** Liga só depois de `ms` ligado sem parar (o esqueleto que não pisca). */
export function useDepoisDe(ms: number, ligado: boolean): boolean {
  const [passou, setPassou] = useState(false);
  useEffect(() => {
    if (!ligado) {
      setPassou(false);
      return;
    }
    const relogio = window.setTimeout(() => setPassou(true), ms);
    return () => window.clearTimeout(relogio);
  }, [ms, ligado]);
  return passou;
}
