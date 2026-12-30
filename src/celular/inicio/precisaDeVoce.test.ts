import { describe, expect, it } from "vitest";
import type { ContaPagar } from "@/types/contaPagar";
import type { ItemOS, OrdemServico } from "@/types/os";
import { linhasDoInicio, montarPrecisaDeVoce } from "./precisaDeVoce";

const HOJE = "2026-11-18";
const SEM_PRECO = [{ id: "x", tipo: "peca", peca_id: null, descricao: "Coxim", quantidade: 1, preco_unitario: 0, desconto: 0 }] as ItemOS[];
const os = (id: string, status: OrdemServico["status"], extra: Partial<OrdemServico> = {}) =>
  ({ id, numero: 1, status, data_abertura: "2026-11-17T12:00:00Z", itens: [], ...extra }) as unknown as OrdemServico;
const conta = (id: string, vencimento: string) => ({ id, descricao: id, valor: 1, vencimento, status: "pendente" }) as ContaPagar;
const chaves = (ordens: OrdemServico[], contasPagar: ContaPagar[] = [], tem: (m: string) => boolean = () => true) =>
  montarPrecisaDeVoce({ ordens, contasPagar, hoje: HOJE }, tem).map((l) => l.chave);

describe("montarPrecisaDeVoce", () => {
  it("falta preço só em OS aberta: orçamento e faturada não entram", () => {
    const todas = (["orcamento", "recusado", "em_andamento", "faturada"] as const).map((s) => os(s, s, { itens: SEM_PRECO }));
    expect(chaves(todas)).toEqual(["falta_preco:em_andamento"]);
  });

  it("a OS pronta e sem preço aparece uma vez só, na falta de preço", () => {
    expect(chaves([os("a", "concluida", { itens: SEM_PRECO }), os("b", "concluida")])).toEqual(["carro_pronto:b", "falta_preco:a"]);
  });

  it("orçamento entra vencido ou vencendo em 2 dias, o mais antigo primeiro", () => {
    const validades = ["2026-11-20", "2026-11-21", "2026-11-10", null];
    expect(chaves(validades.map((validade, i) => os(`o${i}`, "orcamento", { validade })))).toEqual([
      "orcamento_sem_resposta:o2",
      "orcamento_sem_resposta:o0",
    ]);
  });

  it("conta a pagar segue os 3 dias da Central do PC", () => {
    expect(chaves([], [conta("longe", "2026-11-22"), conta("perto", "2026-11-21")])).toEqual(["conta_pagar_vencendo:perto"]);
  });

  it("sem o módulo, a linha some", () => {
    const ordens = [os("a", "concluida"), os("b", "em_andamento", { itens: SEM_PRECO }), os("c", "orcamento", { validade: HOJE })];
    expect(chaves(ordens, [conta("x", HOJE)], (m) => m === "contas_pagar")).toEqual(["conta_pagar_vencendo:x"]);
    expect(chaves(ordens, [conta("x", HOJE)], (m) => m === "ordens_servico")).toHaveLength(3);
  });
});

it("três carros prontos e um orçamento velho não escondem a falta de preço nem a conta vencida", () => {
  const ordens = [os("a", "concluida"), os("b", "concluida"), os("c", "concluida"), os("d", "em_andamento", { itens: SEM_PRECO }), os("e", "orcamento", { validade: HOJE })];
  const linhas = linhasDoInicio(montarPrecisaDeVoce({ ordens, contasPagar: [conta("x", "2026-11-01")], hoje: HOJE }, () => true));
  expect(linhas.map((l) => l.tipo)).toEqual(["carro_pronto", "falta_preco", "conta_pagar_vencendo"]);
});
