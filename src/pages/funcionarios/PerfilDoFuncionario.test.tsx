// @vitest-environment jsdom
/**
 * Teste de TELA do perfil do funcionário (#1099).
 *
 * O que só a tela prova:
 * - as 3 linhas da conta (lucro, comissão, já pago) mostram os MESMOS valores
 *   que a tabela da aba Comissões, com os mesmos dados (a regra não mudou);
 * - "Pagar comissão" pergunta na janela do programa, com o nome e o valor, e
 *   grava o mesmo pagamento que a janela "Registrar pagamento" gravava;
 * - "Desfazer" também pergunta na janela do programa, com o nome.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, within } from "@/testes/tela";
import { diaLocal, hojeLocal } from "@/lib/datas";
import type { ComissaoFechamento } from "@/types/comissaoFechamento";
import type { Funcionario } from "@/types/funcionario";
import type { OrdemParaComissao } from "@/types/os";
import type { Peca } from "@/types/peca";

const registrarComissaoPaga = vi.fn();
const desfazerComissaoPaga = vi.fn();
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ lojaAtual: { id: "l", nome: "Loja" } }) }));
vi.mock("@/lib/funcionarios", () => ({ atualizarFuncionario: vi.fn() }));
vi.mock("@/lib/comissoesFechamentos", () => ({
  registrarComissaoPaga: (...a: unknown[]) => registrarComissaoPaga(...a),
  desfazerComissaoPaga: (...a: unknown[]) => desfazerComissaoPaga(...a),
}));

const { PerfilDoFuncionario } = await import("./PerfilDoFuncionario");
const { ComissoesSection } = await import("./ComissoesSection");

const agora = new Date();
const inicioDoMes = diaLocal(new Date(agora.getFullYear(), agora.getMonth(), 1));
const hoje = hojeLocal();

function os(id: string, numero: number, vendedor: string, tecnico: string, preco: number): OrdemParaComissao {
  return {
    id,
    numero,
    status: "faturada",
    data_abertura: agora.toISOString(),
    data_fechamento: agora.toISOString(),
    vendedor_id: vendedor,
    cliente: { nome: `Cliente ${numero}` },
    itens: [
      {
        id: `i-${id}`,
        tipo: "peca",
        peca_id: "p1",
        servico_id: null,
        tecnico_id: tecnico,
        descricao: "Pneu",
        quantidade: 1,
        preco_unitario: preco,
        desconto: 0,
      },
    ],
  } as unknown as OrdemParaComissao;
}

// Ana vende e faz a OS 7 (ganha pelos dois papéis) e faz o item da OS 8, que o
// Rui vendeu: lucro gerado 50 + 100 = 150; comissão 5 + 5 + 10 = 20.
const ORDENS = [os("os-1", 7, "ana", "ana", 150), os("os-2", 8, "rui", "ana", 200)];
const PECAS = [{ id: "p1", preco_custo: 100 }] as unknown as Peca[];
const ANA = {
  id: "ana",
  nome: "Ana",
  cargo: "Mecânica",
  comissao: 10,
  ativo: true,
  operador: null,
  celular: null,
  telefone: null,
  email: null,
} as unknown as Funcionario;
const RUI = { ...ANA, id: "rui", nome: "Rui" } as Funcionario;
const FUNCIONARIOS = [ANA, RUI];

function pagamento(valorPago: number, extra: Partial<ComissaoFechamento> = {}): ComissaoFechamento {
  return {
    id: "pg-1",
    loja_id: "l",
    funcionario_id: "ana",
    funcionario_nome: "Ana",
    periodo_inicio: inicioDoMes,
    periodo_fim: hoje,
    percentual: 10,
    valor_calculado: 20,
    valor_pago: valorPago,
    data_pagamento: hoje,
    observacao: null,
    snapshot: [
      { ordemId: "os-1", numero: 7, papel: "vendedor", comissao: 5 },
      { ordemId: "os-1", numero: 7, papel: "tecnico", comissao: 5 },
      { ordemId: "os-2", numero: 8, papel: "tecnico", comissao: 10 },
    ],
    operador_id: null,
    criado_em: agora.toISOString(),
    ...extra,
  };
}

function montarPerfil(pagamentos: ComissaoFechamento[] = [], podeDesfazer = false) {
  const onPagamentosMudaram = vi.fn().mockResolvedValue(undefined);
  const r = renderizar(
    <PerfilDoFuncionario
      funcionario={ANA}
      funcionarios={FUNCIONARIOS}
      comissoes={{ ordens: ORDENS, pecas: PECAS, servicos: [], contasReceber: [] }}
      estadoComissoes="pronto"
      pagamentos={pagamentos}
      lojaId="l"
      nomeLoja="Loja"
      podeDesfazer={podeDesfazer}
      onVoltar={vi.fn()}
      onRecarregar={vi.fn().mockResolvedValue(undefined)}
      onPagamentosMudaram={onPagamentosMudaram}
    />,
  );
  return { ...r, onPagamentosMudaram };
}

const texto = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

beforeEach(() => {
  registrarComissaoPaga.mockReset().mockResolvedValue(undefined);
  desfazerComissaoPaga.mockReset().mockResolvedValue(undefined);
});

describe("PerfilDoFuncionario — a conta de 3 linhas", () => {
  it("mostra os mesmos valores que a tabela de Comissões (lucro, comissão e já pago)", () => {
    const pagos = [pagamento(12)];

    // A tabela de hoje, com os mesmos dados.
    const tabela = renderizar(
      <ComissoesSection
        ordens={ORDENS}
        pecas={PECAS}
        servicos={[]}
        funcionarios={FUNCIONARIOS}
        contasReceber={[]}
        lojaId="l"
        nomeLoja="Loja"
        pagamentos={pagos}
        podeDesfazer={false}
        onPagamentosMudaram={vi.fn()}
      />,
    );
    const linhaDaAna = screen
      .getAllByRole("row")
      .find((tr) => tr.querySelector("td")?.textContent?.startsWith("Ana"))!;
    const cells = within(linhaDaAna).getAllByRole("cell");
    // Funcionário | % | Vendeu | Lucro gerado | Comissão | Pagamento | …
    const lucroDaTabela = texto(cells[3]);
    const comissaoDaTabela = texto(cells[4]);
    const pagoDaTabela = texto(cells[5]).match(/R\$\s[\d.,]+/)![0];
    tabela.unmount();

    const { container } = montarPerfil(pagos);
    expect(texto(container.querySelector('[data-linha="lucro"]'))).toBe(lucroDaTabela);
    expect(texto(container.querySelector('[data-linha="comissao"]'))).toBe(comissaoDaTabela);
    expect(texto(container.querySelector('[data-linha="ja-pago"]'))).toBe(pagoDaTabela.replace(/\s+/g, " "));
    // E os números em si: 150 de lucro, 20 de comissão, 12 pagos, 8 a pagar.
    expect(lucroDaTabela).toMatch(/R\$\s150,00/);
    expect(comissaoDaTabela).toMatch(/R\$\s20,00/);
    expect(texto(container.querySelector('[data-linha="a-pagar"]'))).toMatch(/R\$\s8,00/);
    expect(screen.getByText("× 10% = comissão")).toBeInTheDocument();
    expect(screen.getByText(/Em 1 OS vendeu e fez o serviço/)).toBeInTheDocument();
    expect(screen.getByText(/Pago em/)).toBeInTheDocument();
  });

  it("sem porcentagem cadastrada: a frase fica do lado da linha da comissão", () => {
    renderizar(
      <PerfilDoFuncionario
        funcionario={{ ...ANA, comissao: null }}
        funcionarios={[{ ...ANA, comissao: null }, RUI]}
        comissoes={{ ordens: ORDENS, pecas: PECAS, servicos: [], contasReceber: [] }}
        estadoComissoes="pronto"
        pagamentos={[]}
        lojaId="l"
        nomeLoja="Loja"
        podeDesfazer={false}
        onVoltar={vi.fn()}
        onRecarregar={vi.fn()}
        onPagamentosMudaram={vi.fn()}
      />,
    );
    expect(screen.getByText("Comissão (sem % cadastrada)")).toBeInTheDocument();
    expect(screen.getByText(/Preencha "Comissão \(%\)" em Editar dados/)).toBeInTheDocument();
    // Sem comissão não tem o que pagar: o laranja é o "Editar dados".
    expect(screen.queryByRole("button", { name: "Pagar comissão" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Editar dados" })).toBeInTheDocument();
  });
});

describe("PerfilDoFuncionario — pagar e desfazer com a janela do programa", () => {
  it("Pagar comissão pergunta com o nome e o valor; Cancelar não grava nada", async () => {
    const { user } = montarPerfil();
    await user.click(screen.getByRole("button", { name: "Pagar comissão" }));

    const janela = screen.getByRole("dialog", { name: /Pagar a comissão de Ana: R\$\s20,00\?/ });
    await user.click(within(janela).getByRole("button", { name: "Cancelar" }));
    expect(registrarComissaoPaga).not.toHaveBeenCalled();
  });

  it("confirmar grava o mesmo pagamento da janela antiga, uma vez só mesmo com 2 cliques", async () => {
    const { user, onPagamentosMudaram } = montarPerfil();
    await user.click(screen.getByRole("button", { name: "Pagar comissão" }));
    const janela = screen.getByRole("dialog", { name: /Pagar a comissão de Ana/ });
    const confirmar = within(janela).getByRole("button", { name: "Pagar comissão" });
    await user.dblClick(confirmar);

    expect(registrarComissaoPaga).toHaveBeenCalledTimes(1);
    expect(registrarComissaoPaga.mock.calls[0][0]).toEqual({
      loja_id: "l",
      funcionario_id: "ana",
      funcionario_nome: "Ana",
      periodo_inicio: inicioDoMes,
      periodo_fim: hoje,
      percentual: 10,
      valor_calculado: 20,
      valor_pago: 20,
      data_pagamento: hoje,
      observacao: null,
      snapshot: [
        { ordemId: "os-1", numero: 7, papel: "vendedor", comissao: 5 },
        { ordemId: "os-1", numero: 7, papel: "tecnico", comissao: 5 },
        { ordemId: "os-2", numero: 8, papel: "tecnico", comissao: 10 },
      ],
      custo_conferido: true,
    });
    expect(onPagamentosMudaram).toHaveBeenCalled();
  });

  it("período já pago: não oferece pagar de novo", () => {
    montarPerfil([pagamento(20)]);
    expect(screen.queryByRole("button", { name: "Pagar comissão" })).not.toBeInTheDocument();
  });

  it("Desfazer pergunta na janela do programa, com o nome, e só então desfaz", async () => {
    const { user, onPagamentosMudaram } = montarPerfil([pagamento(20)], true);
    await user.click(screen.getByRole("button", { name: /Mais ações — o pagamento de/ }));
    await user.click(screen.getByRole("menuitem", { name: "Desfazer pagamento" }));

    const janela = screen.getByRole("dialog", { name: /Desfazer o pagamento de Ana/ });
    expect(desfazerComissaoPaga).not.toHaveBeenCalled();
    await user.click(within(janela).getByRole("button", { name: "Desfazer pagamento" }));
    expect(desfazerComissaoPaga).toHaveBeenCalledWith("pg-1");
    expect(onPagamentosMudaram).toHaveBeenCalled();
  });
});
