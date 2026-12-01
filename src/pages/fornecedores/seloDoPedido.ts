import type { TipoDeSelo } from "@/components/Selo";
import type { StatusPedidoCompra } from "@/types/pedidoCompra";

// Cor, ícone e palavra (regra 4 do visual novo): "pendente" e "parcial" ainda
// pedem uma ação (receber o que falta), então não são verdes. O "parcial" é
// azul, "em andamento", pra não parecer igual ao "pendente". Usado na aba
// Pedidos e no perfil do fornecedor (#1098).
export const SELO_DO_PEDIDO: Record<StatusPedidoCompra, { tipo: TipoDeSelo; cancelado?: true }> = {
  pendente: { tipo: "atencao" },
  parcial: { tipo: "info" },
  recebido: { tipo: "ok" },
  cancelado: { tipo: "neutro", cancelado: true },
};
