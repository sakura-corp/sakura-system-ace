import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Abas } from "@/components/Abas";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { lerPedidoVerNota } from "@/schemas/centralDoDia";
import type { TipoNotaFiscal } from "@/types/notaFiscal";
import { ArquivosSection } from "./ArquivosSection";

// As abas dizem o que tem em cada uma, com a sigla junto (visual novo,
// tarefa 12, #990): "NFC-e" sozinho é nome de quem programa. Os mesmos nomes
// da "Nota do cliente" das Ordens de Serviço (tarefa 7).
const ABAS: { valor: TipoNotaFiscal; nome: string }[] = [
  { valor: "nfe", nome: "Notas das peças (NFC-e)" },
  { valor: "nfse", nome: "Notas dos serviços (NFS-e)" },
];

export function NotasFiscaisPage() {
  const location = useLocation();
  const navigate = useNavigate();
  // O "Ver a nota" da Central do dia (#856): abre já na aba da nota (lido na
  // primeira montagem, pra não buscar à toa a lista da outra aba).
  const [pedido, setPedido] = useState(() => lerPedidoVerNota(location.state));
  const [aba, setAba] = useState<TipoNotaFiscal>(() => pedido?.tipoDaNota ?? "nfe");

  // Limpa o `state` na hora (mesmo jeito da OS): voltar pra esta tela depois
  // não destaca a nota de novo. Um pedido novo com a tela aberta também vale.
  useEffect(() => {
    const novo = lerPedidoVerNota(location.state);
    if (!novo) return;
    setPedido(novo);
    setAba(novo.tipoDaNota);
    navigate(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  function escolherAba(nova: TipoNotaFiscal) {
    // Trocou de aba na mão: o destaque não volta ao voltar pra aba da nota.
    setPedido(null);
    setAba(nova);
  }
  return (
    <div className="space-y-6">
      <header className="flex items-start gap-3">
        <BotaoVoltar />
        <div className="min-w-0">
          <h1 className="font-titulo text-titulo font-bold text-texto">Notas Fiscais</h1>
          <p className="text-corpo text-texto-2">
            As notas de cada mês: as emitidas pelo sistema entram aqui sozinhas, e as feitas
            por fora você envia pelo XML.
          </p>
        </div>
      </header>

      <Abas
        rotulo="Qual tipo de nota"
        ativa={aba}
        aoEscolher={escolherAba}
        prefixoId="aba-notas"
        painel="painel-notas"
        abas={ABAS}
      />

      <div role="tabpanel" id="painel-notas" aria-labelledby={`aba-notas-${aba}`}>
        {/* `key`: cada aba monta a lista do zero, pra as notas da aba de antes
            não ficarem na tela (com as ações funcionando) enquanto as da nova
            carregam (revisão da #1095). */}
        <ArquivosSection
          key={aba}
          tipo={aba}
          notaPedidaId={pedido?.tipoDaNota === aba ? pedido.verNotaId : null}
        />
      </div>
    </div>
  );
}
