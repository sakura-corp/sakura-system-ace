import { ClipboardList, House, Search, Users, type LucideIcon } from "lucide-react";
import { MODULOS, temPermissao, type ModuloChave, type Operador } from "@/types/operador";

export interface Lugar {
  rota: string;
  /** O nome curto, embaixo do ícone. */
  rotulo: string;
  titulo: string;
  icone: LucideIcon;
}

const INICIO: Lugar = { rota: "/", rotulo: "Início", titulo: "Início", icone: House };
const OS: Lugar = { rota: "/os", rotulo: "OS", titulo: "Ordens de Serviço", icone: ClipboardList };
const BUSCAR: Lugar = { rota: "/buscar", rotulo: "Buscar", titulo: "Buscar", icone: Search };
const EQUIPE: Lugar = { rota: "/equipe", rotulo: "Equipe", titulo: "Equipe", icone: Users };

/**
 * Os lugares da barra de baixo que esta pessoa tem (no máximo quatro), pelas
 * mesmas permissões do PC. Esconder o lugar é só conforto: quem protege o
 * dado é o banco (RLS).
 *
 * O Início não pede o módulo `painel`: no celular cada papel tem o seu
 * (Leva 9, onda 2). Sem módulo nenhum, a lista vem vazia.
 */
export function lugaresDoOperador(operador: Operador): Lugar[] {
  const tem = (...modulos: ModuloChave[]) => modulos.some((m) => temPermissao(operador, m));
  if (!tem(...MODULOS.map((m) => m.chave))) return [];
  return [
    INICIO,
    ...(tem("ordens_servico") ? [OS] : []),
    ...(tem("ordens_servico", "clientes", "estoque") ? [BUSCAR] : []),
    ...(operador.admin ? [EQUIPE] : []),
  ];
}
