// @vitest-environment jsdom
/**
 * Teste de TELA da venda de balcão (item FN-09), no mesmo padrão dos
 * formulários que mexem em dinheiro (item TR-07.2). Cada teste guarda uma
 * promessa da tela, não um detalhe de implementação:
 *   • o leitor de código de barras põe a peça, e passar de novo soma;
 *   • com várias peças parecidas, o Enter não chuta uma;
 *   • o que chega no `onRegistrar` é o que a pessoa viu (Consumidor, peças,
 *     total, pagamento);
 *   • venda no Consumidor não oferece "a receber depois";
 *   • as peças ficam travadas enquanto o pagamento está aberto.
 */
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { ReactNode } from "react";
// O FaturamentoCard lê a loja atual e o Pix dela; aqui a loja não tem Pix.
// O rodapé mostra o lucro previsto (#1087): o custo das peças só vem pra quem tem o Estoque.
const { operadorDoTeste, listarPecas } = vi.hoisted(() => ({
  operadorDoTeste: { admin: false, permissoes: [] as string[], permissoes_finas: ["ver_custo"] },
  listarPecas: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ lojaAtual: { id: "loja-1" }, operador: operadorDoTeste }),
}));
vi.mock("@/lib/pecas", () => ({ listarPecas }));
vi.mock("@/lib/configuracoes", () => ({
  buscarConfiguracaoPix: async () => null,
}));
import { useEnterParaProximoCampo } from "@/hooks/useEnterParaProximoCampo";
import { renderizar, screen, within } from "@/testes/tela";
import { VendaBalcaoForm } from "./VendaBalcaoForm";
import { CLIENTE_CONSUMIDOR_ID } from "@/types/cliente";
import type { Cliente } from "@/types/cliente";
import type { PecaJanela } from "@/types/peca";

beforeEach(() => {
  operadorDoTeste.permissoes = [];
  listarPecas.mockReset().mockResolvedValue([]);
});

const pecas = [
  {
    id: "palheta",
    descricao: 'Palheta 20"',
    codigo_interno: "PAL20",
    codigo_barras: "7891234567890",
    marca: "Bosch",
    preco_venda: 35,
    preco_custo: 18,
  },
  {
    id: "palheta-22",
    descricao: 'Palheta 22"',
    codigo_interno: "PAL22",
    codigo_barras: "7891234567891",
    marca: "Bosch",
    preco_venda: 38,
    preco_custo: 19,
  },
  {
    id: "bateria",
    descricao: "Bateria 60Ah",
    codigo_interno: "BAT60",
    codigo_barras: "7890000000001",
    marca: "Moura",
    preco_venda: 520,
    preco_custo: 390,
  },
].map((p) => ({ modelo: null, medida: null, ativo: true, ...p }) as unknown as PecaJanela);

const clientes = [
  { id: "cliente-1", nome: "Ana Souza", tipo_pessoa: "fisica", cpf_cnpj: "123.456.789-09", veiculos: [] },
] as unknown as Cliente[];

const CLIENTES_JANELA_ANA = { id: "cliente-1", nome: "Ana Souza", tipo_pessoa: "fisica", cpf_cnpj: null, veiculos: [] };

function montar(sobrescrever: Partial<Parameters<typeof VendaBalcaoForm>[0]> = {}) {
  const onRegistrar = vi.fn().mockResolvedValue(undefined);
  const tela = renderizar(
    <VendaBalcaoForm
      clientes={clientes}
      pecas={pecas}
      funcionarios={[{ id: "func-1", nome: "Carlos", cargo: null, operador_id: "op-1", loja_id: "l", ativo: true }]}
      funcionarioAtualId="func-1"
      saldoPorPeca={new Map([["palheta", 10], ["bateria", 0]])}
      saldoCarregado
      jurosParcelas={[]}
      onRegistrar={onRegistrar}
      onCadastrarCliente={vi.fn()}
      onCancelar={vi.fn()}
      {...sobrescrever}
    />,
  );
  const busca = screen.queryByPlaceholderText(/passe o leitor/) as HTMLElement; // some no "Virar venda"
  return { ...tela, onRegistrar, busca };
}

// #1327: se a ligação com a permissão se perder, a sobra volta a aparecer.
it("sem \"Ver custo e lucro\", o rodapé da venda não mostra a sobra", async () => {
  operadorDoTeste.permissoes = ["ordens_servico", "estoque"];
  const finas = operadorDoTeste.permissoes_finas;
  operadorDoTeste.permissoes_finas = [];
  const { user, busca } = montar();
  await user.type(busca, "7891234567890{Enter}");
  expect(await screen.findByText('sobra prevista: só com "Ver custo e lucro"')).toBeInTheDocument();
  operadorDoTeste.permissoes_finas = finas;
});

/** O app de verdade liga o "Enter pula de campo" pra tela inteira (App.tsx). */
function ComAtalhoDoEnter({ children }: { children: ReactNode }) {
  useEnterParaProximoCampo();
  return <>{children}</>;
}

/** O total grande da barra do rodapé (#1087): o rótulo em cima, o valor embaixo. */
// ("Total" também é o cabeçalho da coluna da tabela; a barra vem depois dela.)
const totalDaBarra = () => screen.getAllByText("Total").at(-1)!.parentElement as HTMLElement;

function linhas() {
  return screen.queryAllByRole("row").slice(1); // tira o cabeçalho
}

describe("VendaBalcaoForm", () => {
  it("o leitor põe a peça pelo código de barras, e passar de novo soma na mesma linha", async () => {
    const { user, busca } = montar();
    expect(busca).toHaveFocus();

    await user.type(busca, "7891234567890{Enter}");
    expect(linhas()).toHaveLength(1);
    expect(screen.getByLabelText(/Quantidade de Palheta 20/)).toHaveValue(1);
    expect(busca).toHaveValue("");
    expect(busca).toHaveFocus();

    await user.type(busca, "7891234567890{Enter}");
    expect(linhas()).toHaveLength(1);
    expect(screen.getByLabelText(/Quantidade de Palheta 20/)).toHaveValue(2);
    expect(totalDaBarra()).toHaveTextContent(/R\$\s*70,00/);
  });

  it("com o atalho global do Enter ligado, o leitor continua na busca pra próxima peça", async () => {
    // Sem segurar o Enter, o atalho do app (Enter pula de campo) levaria o
    // foco pra quantidade, e a segunda peça passada no leitor cairia lá.
    //
    // O atalho só considera campo VISÍVEL (`offsetParent !== null`), e o
    // jsdom não calcula layout — pra ele todo campo é invisível, e o atalho
    // nunca faria nada, deixando este teste verde por engano. Por isso o
    // `offsetParent` é simulado aqui, só neste teste.
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetParent");
    Object.defineProperty(HTMLElement.prototype, "offsetParent", {
      configurable: true,
      get() {
        return this.parentNode;
      },
    });
    onTestFinished(() => {
      if (original) Object.defineProperty(HTMLElement.prototype, "offsetParent", original);
    });

    const { user } = renderizar(
      <ComAtalhoDoEnter>
        <VendaBalcaoForm
          clientes={clientes}
          pecas={pecas}
          funcionarios={[]}
          funcionarioAtualId=""
          saldoPorPeca={new Map()}
          saldoCarregado={false}
          jurosParcelas={[]}
          onRegistrar={vi.fn()}
          onCadastrarCliente={vi.fn()}
          onCancelar={vi.fn()}
        />
      </ComAtalhoDoEnter>,
    );
    const busca = screen.queryByPlaceholderText(/passe o leitor/) as HTMLElement; // some no "Virar venda"
    await user.type(busca, "BAT60{Enter}7891234567890{Enter}");
    expect(busca).toHaveFocus();
    expect(linhas()).toHaveLength(2);
  });

  it("com várias peças parecidas, o Enter não chuta: mostra a lista pra escolher", async () => {
    const { user, busca } = montar();
    await user.type(busca, "palheta{Enter}");

    expect(linhas()).toHaveLength(0);
    expect(screen.getByText(/Mais de uma peça parecida/)).toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: /Palheta 22"/ }));
    expect(screen.getByLabelText(/Quantidade de Palheta 22/)).toHaveValue(1);
  });

  it("avisa quando a venda deixa o estoque negativo, sem impedir", async () => {
    const { user, busca } = montar();
    await user.type(busca, "BAT60{Enter}");
    expect(screen.getByText(/o estoque fica negativo em 1/)).toBeInTheDocument();
  });

  it("não vai pro pagamento sem peça nenhuma", async () => {
    const { user, onRegistrar } = montar();
    await user.click(screen.getByRole("button", { name: "Ir para o pagamento" }));
    expect(screen.getByText(/Passe o leitor ou procure uma peça pra começar/)).toBeInTheDocument();
    expect(screen.queryByText("Confirmar venda")).not.toBeInTheDocument();
    expect(onRegistrar).not.toHaveBeenCalled();
  });

  it("no Consumidor, registra com o que a pessoa viu e não oferece 'a receber depois'", async () => {
    const { user, busca, onRegistrar } = montar();
    await user.type(busca, "7891234567890{Enter}7891234567890{Enter}BAT60{Enter}");
    await user.click(screen.getByRole("button", { name: "Ir para o pagamento" }));

    expect(screen.queryByText("A receber depois")).not.toBeInTheDocument();
    expect(screen.getByText(/Venda no Consumidor é recebida na hora/)).toBeInTheDocument();

    // A forma começa vazia (#1106): quem recebe escolhe.
    await user.selectOptions(screen.getByRole("combobox", { name: "Forma de pagamento" }), "pix");
    await user.click(screen.getByRole("button", { name: "Confirmar venda" }));
    // A pergunta de antes de fechar é a janela do programa, não mais o confirm() (#1088).
    await user.click(await screen.findByRole("button", { name: "Fechar a venda" }));

    expect(onRegistrar).toHaveBeenCalledTimes(1);
    const [venda, itens, pagamento] = onRegistrar.mock.calls[0];
    expect(venda).toEqual({
      cliente_id: CLIENTE_CONSUMIDOR_ID,
      vendedor_id: "func-1",
      origem: null,
      origem_detalhe: null,
    });
    expect(itens.map((i: { peca_id: string; quantidade: number; tipo: string }) => [i.peca_id, i.quantidade, i.tipo])).toEqual([
      ["palheta", 2, "peca"],
      ["bateria", 1, "peca"],
    ]);
    expect(pagamento).toEqual({
      pagamentos: [{ formaPagamento: "pix", valor: 590, cobradoNaTela: 590 }],
      parcelas: 1,
      previsaoRecebimento: null,
    });
  });

  it("sem o módulo Clientes não afirma que o cliente está sem CPF (o CPF só não chega pela janela)", async () => {
    // Migration 0068: pela janela vem só o nome, então `cpf_cnpj` chega null
    // mesmo quando o cadastro tem CPF — e a nota o busca na hora de emitir.
    const { user } = montar({
      podeVerCadastro: false,
      clientes: [{ ...CLIENTES_JANELA_ANA }] as never,
    });
    await user.click(screen.getByDisplayValue(/Consumidor/));
    await user.click(screen.getByRole("button", { name: "Ana Souza" }));
    expect(screen.getByText("A nota sai no CPF/CNPJ do cadastro dele, se tiver.")).toBeInTheDocument();
    expect(screen.queryByText(/está sem CPF\/CNPJ no cadastro/)).not.toBeInTheDocument();
  });

  it("com cliente de verdade, 'a receber depois' volta a existir", async () => {
    const { user, busca } = montar();
    await user.click(screen.getByDisplayValue(/Consumidor/));
    await user.click(screen.getByRole("button", { name: "Ana Souza" }));
    expect(screen.getByText("A nota sai no CPF dele.")).toBeInTheDocument();

    await user.type(busca, "BAT60{Enter}");
    await user.click(screen.getByRole("button", { name: "Ir para o pagamento" }));
    expect(screen.getByText("A receber depois")).toBeInTheDocument();
  });

  it("com o pagamento aberto as peças travam, e 'Mudar as peças' destrava", async () => {
    const { user, busca } = montar();
    await user.type(busca, "BAT60{Enter}");
    await user.click(screen.getByRole("button", { name: "Ir para o pagamento" }));

    expect(screen.getByLabelText(/Quantidade de Bateria/)).toBeDisabled();
    expect(busca).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Mudar as peças" }));
    expect(screen.getByLabelText(/Quantidade de Bateria/)).toBeEnabled();
    expect(screen.queryByText("Confirmar venda")).not.toBeInTheDocument();
  });

  it("tirar a peça da venda tira a linha e o valor", async () => {
    const { user, busca } = montar();
    await user.type(busca, "BAT60{Enter}");
    const linha = linhas()[0];
    await user.click(within(linha).getByRole("button", { name: /Tirar Bateria/ }));
    expect(linhas()).toHaveLength(0);
    expect(totalDaBarra()).toHaveTextContent(/R\$\s*0,00/);
  });

  it("o rodapé mostra o lucro previsto com o custo das peças (só com o módulo Estoque)", async () => {
    operadorDoTeste.permissoes = ["estoque"];
    listarPecas.mockResolvedValue([{ id: "palheta", preco_custo: 18 }]);
    const { user, busca } = montar();
    await user.type(busca, "7891234567890{Enter}7891234567890{Enter}"); // 2 × (35 − 18)

    expect(await screen.findByText(/sobra prevista/)).toHaveTextContent(/▲.*R\$\s*34,00/);
  });

  it("sem a permissão do Estoque, o lucro 'aparece ao salvar' (o custo não chega)", async () => {
    const { user, busca } = montar();
    await user.type(busca, "7891234567890{Enter}");

    expect(screen.getByText(/sobra prevista: aparece ao salvar/)).toBeInTheDocument();
    expect(listarPecas).not.toHaveBeenCalled();
  });

  describe("o motivo do desconto (#1323)", () => {
    const campoMotivo = () => screen.queryByRole("textbox", { name: /Motivo do desconto de Palheta 20/ });

    it("o campo e a prévia só aparecem com desconto", async () => {
      const { user, busca } = montar();
      await user.type(busca, "7891234567890{Enter}");
      expect(campoMotivo()).not.toBeInTheDocument();

      await user.type(screen.getByLabelText(/^Desconto de Palheta 20/), "5");
      expect(campoMotivo()).toBeInTheDocument();
      expect(screen.getByText(/De R\$\s*35,00 por R\$\s*30,00/)).toBeInTheDocument();
    });

    it.each(["Ir para o pagamento", "Salvar como orçamento"])("sem motivo, '%s' não segue e diz o que falta", async (botao) => {
      const onSalvarOrcamento = vi.fn().mockResolvedValue(undefined);
      const { user, busca } = montar({ onSalvarOrcamento });
      await user.type(busca, "7891234567890{Enter}");
      await user.type(screen.getByLabelText(/^Desconto de Palheta 20/), "5");
      await user.click(screen.getByRole("button", { name: botao }));

      expect(screen.getByText(/Diga o motivo do desconto/)).toBeInTheDocument();
      expect(screen.queryByText("Confirmar venda")).not.toBeInTheDocument();
      expect(onSalvarOrcamento).not.toHaveBeenCalled();
    });

    it("com motivo registra, e o motivo vai com a peça", async () => {
      const { user, busca, onRegistrar } = montar();
      await user.type(busca, "7891234567890{Enter}");
      await user.type(screen.getByLabelText(/^Desconto de Palheta 20/), "5");
      await user.type(campoMotivo()!, "cliente antigo");
      await user.click(screen.getByRole("button", { name: "Ir para o pagamento" }));
      await user.selectOptions(screen.getByRole("combobox", { name: "Forma de pagamento" }), "pix");
      await user.click(screen.getByRole("button", { name: "Confirmar venda" }));
      await user.click(await screen.findByRole("button", { name: "Fechar a venda" }));

      expect(onRegistrar.mock.calls[0][1][0]).toMatchObject({ desconto: 5, desconto_motivo: "cliente antigo" });
      expect(onRegistrar.mock.calls[0][1][0]).not.toHaveProperty("desconto_por");
    });

    it("desconto um centavo maior que a peça: a frase aparece uma vez só e não segue", async () => {
      const { user, busca } = montar();
      await user.type(busca, "7891234567890{Enter}");
      await user.type(screen.getByLabelText(/^Desconto de Palheta 20/), "35.01");
      await user.type(campoMotivo()!, "cortesia");
      await user.click(screen.getByRole("button", { name: "Ir para o pagamento" }));

      expect(screen.getAllByText(/O desconto não pode ser maior/)).toHaveLength(1);
      expect(screen.queryByText("Confirmar venda")).not.toBeInTheDocument();
    });
  });

  describe("Salvar como orçamento (#888)", () => {
    it("sem a função, o botão nem aparece", () => {
      montar();
      expect(screen.queryByRole("button", { name: "Salvar como orçamento" })).not.toBeInTheDocument();
    });

    it("sem cliente, guarda no Consumidor com as peças, sem abrir o pagamento", async () => {
      const onSalvarOrcamento = vi.fn().mockResolvedValue(undefined);
      const { user, busca, onRegistrar } = montar({ onSalvarOrcamento });
      await user.type(busca, "7891234567890{Enter}BAT60{Enter}");
      await user.click(screen.getByRole("button", { name: "Salvar como orçamento" }));

      expect(onSalvarOrcamento).toHaveBeenCalledTimes(1);
      const [venda, itens] = onSalvarOrcamento.mock.calls[0];
      expect(venda).toEqual({
        cliente_id: CLIENTE_CONSUMIDOR_ID,
        vendedor_id: "func-1",
        origem: null,
        origem_detalhe: null,
      });
      expect(itens.map((i: { peca_id: string; quantidade: number }) => [i.peca_id, i.quantidade])).toEqual([
        ["palheta", 1],
        ["bateria", 1],
      ]);
      expect(screen.queryByText("Confirmar venda")).not.toBeInTheDocument();
      expect(onRegistrar).not.toHaveBeenCalled();
    });

    it("sem peça nenhuma não guarda: pede a peça, como a venda", async () => {
      const onSalvarOrcamento = vi.fn().mockResolvedValue(undefined);
      const { user } = montar({ onSalvarOrcamento });
      await user.click(screen.getByRole("button", { name: "Salvar como orçamento" }));
      expect(screen.getByText(/Passe o leitor ou procure uma peça pra começar/)).toBeInTheDocument();
      expect(onSalvarOrcamento).not.toHaveBeenCalled();
    });

    it("se falhar, mostra o erro e deixa tentar de novo", async () => {
      const onSalvarOrcamento = vi.fn().mockRejectedValue(new Error("Sem conexão com o banco."));
      const { user, busca } = montar({ onSalvarOrcamento });
      await user.type(busca, "BAT60{Enter}");
      await user.click(screen.getByRole("button", { name: "Salvar como orçamento" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(/Sem conexão/);
      expect(screen.getByRole("button", { name: "Salvar como orçamento" })).toBeEnabled();
    });
  });

  describe("Virar venda (#888)", () => {
    const orcamento = {
      id: "orc-1",
      numero: null,
      numero_orcamento: 7,
      status: "orcamento",
      tipo: "venda_balcao",
      cliente_id: "cliente-1",
      vendedor_id: "func-1",
      origem: null,
      origem_detalhe: null,
      itens: [
        { id: "i1", tipo: "peca", peca_id: "palheta", descricao: 'Palheta 20"', quantidade: 2, preco_unitario: 30, desconto: 0 },
        { id: "i2", tipo: "servico", peca_id: null, descricao: "Instalação", quantidade: 1, preco_unitario: 10, desconto: 0 },
      ],
    } as unknown as import("@/types/os").OrdemServico;

    it("abre com o cliente e as peças do orçamento, travadas, sem busca nem 'Salvar como orçamento'", async () => {
      montar({ orcamento, onSalvarOrcamento: vi.fn() });

      expect(screen.getByText(/Virar venda — Orçamento 7/)).toBeInTheDocument();
      expect(linhas()).toHaveLength(1);
      expect(screen.getByLabelText(/Quantidade de Palheta 20/)).toHaveValue(2);
      expect(screen.getByLabelText(/Quantidade de Palheta 20/)).toHaveAttribute("readonly");
      expect(screen.getByLabelText(/Preço de Palheta 20/)).toHaveValue(30);
      expect(screen.getByLabelText(/Preço de Palheta 20/)).toHaveAttribute("readonly");
      expect(screen.getByLabelText(/Desconto de Palheta 20/)).toHaveAttribute("readonly");
      expect(screen.queryByRole("button", { name: /Tirar Palheta/ })).not.toBeInTheDocument();
      expect(screen.queryByPlaceholderText(/passe o leitor/)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Salvar como orçamento" })).not.toBeInTheDocument();
      expect(screen.getByDisplayValue("Ana Souza")).toBeInTheDocument();
      expect(totalDaBarra()).toHaveTextContent(/R\$\s*60,00/);
    });

    it("o pagamento sai com o cliente e as peças do orçamento", async () => {
      const { user, onRegistrar } = montar({ orcamento });
      await user.click(screen.getByRole("button", { name: "Ir para o pagamento" }));
      // A forma começa vazia (#1106): quem recebe escolhe.
      await user.selectOptions(screen.getByRole("combobox", { name: "Forma de pagamento" }), "pix");
      await user.click(screen.getByRole("button", { name: "Confirmar venda" }));
      await user.click(await screen.findByRole("button", { name: "Fechar a venda" }));

      expect(onRegistrar).toHaveBeenCalledTimes(1);
      const [venda, itens, pagamento] = onRegistrar.mock.calls[0];
      expect(venda.cliente_id).toBe("cliente-1");
      expect(itens.map((i: { peca_id: string; quantidade: number }) => [i.peca_id, i.quantidade])).toEqual([["palheta", 2]]);
      expect(pagamento.pagamentos).toEqual([{ formaPagamento: "pix", valor: 60, cobradoNaTela: 60 }]);
    });

    it.each([
      ["com motivo", { desconto_motivo: "cliente antigo", desconto_por_nome: "Operadora Exemplo" }, "Desconto: cliente antigo (por Operadora Exemplo)"],
      ["de antes do motivo", {}, "Desconto sem motivo registrado"],
    ])("desconto do orçamento %s: mostra o que está gravado, sem campo, e segue (#1323)", async (_, extra, texto) => {
      const itens = [{ ...orcamento.itens![0], desconto: 10, ...extra }];
      const { user } = montar({ orcamento: { ...orcamento, itens } });
      expect(screen.getByText(texto)).toBeInTheDocument();
      expect(screen.queryByRole("textbox", { name: /Motivo do desconto/ })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Ir para o pagamento" }));
      expect(screen.getByText("Confirmar venda")).toBeInTheDocument();
    });

    it("o aviso de saldo insuficiente continua (aviso, nunca tranca)", async () => {
      montar({ orcamento, saldoPorPeca: new Map([["palheta", 1]]) });
      expect(screen.getByText(/o estoque fica negativo em 1/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Ir para o pagamento" })).toBeEnabled();
    });
  });

  it("a venda só procura peça: sem serviço e sem 'sem cadastro'", async () => {
    const { user, busca } = montar();
    await user.type(busca, "zzzz");

    expect(screen.getByText(/Nenhuma peça com “zzzz”/)).toBeInTheDocument();
    // Fora o <select> do "De onde veio" (#1021): nenhuma opção na lista da busca.
    expect(screen.queryAllByRole("option").filter((o) => !o.closest("select"))).toHaveLength(0);
  });
});

// Leva 9 · 0.6 (#1321): sem "Faturar e receber" a tela não recebe `onRegistrar`
// e só guarda orçamento: nenhum caminho chega a cobrar.
describe("VendaBalcaoForm sem cobrança (só orçamento de balcão)", () => {
  function semCobranca(sobrescrever: Parameters<typeof montar>[0] = {}) {
    const onSalvarOrcamento = vi.fn().mockResolvedValue(undefined);
    const tela = montar({ onRegistrar: undefined, onSalvarOrcamento, ...sobrescrever });
    return { ...tela, onSalvarOrcamento };
  }

  it("o único botão que grava é o Salvar orçamento, e o Enter num campo salva em vez de cobrar", async () => {
    const { user, onSalvarOrcamento } = semCobranca();
    expect(screen.getByRole("heading", { name: "Orçamento de balcão" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar orçamento" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ir para o pagamento" })).not.toBeInTheDocument();

    await user.type(screen.getByRole("combobox", { name: /Buscar/ }), "BAT60{Enter}");
    await user.type(screen.getByLabelText("Quantidade de Bateria 60Ah"), "{Enter}");

    expect(onSalvarOrcamento).toHaveBeenCalledTimes(1);
    expect(onSalvarOrcamento.mock.calls[0][1]).toEqual([
      expect.objectContaining({ peca_id: "bateria", quantidade: 1, preco_unitario: 520 }),
    ]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  const gravado = {
    id: "b1",
    numero: null,
    numero_orcamento: 4,
    tipo: "venda_balcao",
    status: "orcamento",
    cliente_id: CLIENTE_CONSUMIDOR_ID,
    vendedor_id: null,
    itens: [
      { id: "i1", tipo: "peca", peca_id: "palheta", descricao: 'Palheta 20"', quantidade: 2, preco_unitario: 30, desconto: 0 },
    ],
  } as unknown as Parameters<typeof VendaBalcaoForm>[0]["orcamento"];

  it("abrindo um orçamento guardado dá pra mudar a quantidade e pôr peça; a linha gravada não sai", async () => {
    const { user, onSalvarOrcamento } = semCobranca({ orcamento: gravado });
    expect(screen.getByRole("heading", { name: "Orçamento 4" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tirar Palheta 20/ })).not.toBeInTheDocument();
    const quantidade = screen.getByLabelText('Quantidade de Palheta 20"');
    await user.clear(quantidade);
    await user.type(quantidade, "3");
    await user.type(screen.getByRole("combobox", { name: /Buscar/ }), "BAT60{Enter}");
    // A peça posta agora ainda sai.
    expect(screen.getByRole("button", { name: /Tirar Bateria/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Salvar orçamento" }));

    expect(onSalvarOrcamento.mock.calls[0][1]).toEqual([
      expect.objectContaining({ peca_id: "palheta", quantidade: 3, preco_unitario: 30 }),
      expect.objectContaining({ peca_id: "bateria", quantidade: 1 }),
    ]);
  });
});
