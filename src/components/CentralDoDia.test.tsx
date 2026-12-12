// @vitest-environment jsdom
/**
 * A Central do dia na tela (#454): quem não tem o módulo nem pergunta ao
 * banco; lista vazia diz "nada pendente hoje" (e só quando sabe); o botão leva
 * à ação. A regra em si está em `schemas/centralDoDia.test.ts`.
 */
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, waitFor } from "@/testes/tela";
import type { DadosDaSugestao } from "@/lib/sugestaoCompra";
import { REGRAS_PADRAO_DA_LOJA } from "@/schemas/estoque";
import type { Operador } from "@/types/operador";
import type { OrdemServico } from "@/types/os";
import type { ContaPagar } from "@/types/contaPagar";
import type { MovimentoCaixa } from "@/types/caixa";

const listarNotasComErro = vi.fn();
const listarFechamentosCaixa = vi.fn();
const listarContasReceber = vi.fn();
const carregarDadosDaSugestao = vi.fn();
const listarModelosWhatsapp = vi.fn();
const listarNotasDoMesParaPacote = vi.fn();
const gerarPacoteContabilidade = vi.fn();
const buscarContatoContabilidade = vi.fn();
const registrarMensagemAberta = vi.fn();
const abrirConversaWhatsapp = vi.fn();
vi.mock("@/lib/notasFiscais", () => ({
  listarNotasComErro: (...a: unknown[]) => listarNotasComErro(...a),
  listarNotasDoMesParaPacote: (...a: unknown[]) => listarNotasDoMesParaPacote(...a),
  gerarPacoteContabilidade: (...a: unknown[]) => gerarPacoteContabilidade(...a),
}));
vi.mock("@/lib/contabilidade", () => ({
  buscarContatoContabilidade: (...a: unknown[]) => buscarContatoContabilidade(...a),
}));
vi.mock("@/lib/whatsapp", () => ({
  abrirConversaWhatsapp: (...a: unknown[]) => abrirConversaWhatsapp(...a),
}));
vi.mock("@/lib/fechamentoCaixa", () => ({ listarFechamentosCaixa: (...a: unknown[]) => listarFechamentosCaixa(...a) }));
vi.mock("@/lib/contasReceber", () => ({ listarContasReceber: (...a: unknown[]) => listarContasReceber(...a) }));
vi.mock("@/lib/sugestaoCompra", () => ({
  carregarDadosDaSugestao: (...a: unknown[]) => carregarDadosDaSugestao(...a),
}));
vi.mock("@/lib/modelosWhatsapp", () => ({
  listarModelosWhatsapp: (...a: unknown[]) => listarModelosWhatsapp(...a),
  registrarMensagemAberta: (...a: unknown[]) => registrarMensagemAberta(...a),
  textoDoModelo: (m: Record<string, string>, c: never) => m[c] ?? modeloPorChave(c).padrao,
}));
import { modeloPorChave } from "@/schemas/whatsapp";
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
// A barra de rolagem própria (AreaRolavel) mede com ResizeObserver, que o jsdom não tem.
vi.mock("@/components/AreaRolavel", () => ({
  AreaRolavel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

function dadosVazios(): DadosDaSugestao {
  return {
    pecas: [],
    saldos: new Map(),
    movimentos: [],
    cotacoes: [],
    pedidos: [],
    pedidosParaPrazo: [],
    entradasDePedido: [],
    regras: REGRAS_PADRAO_DA_LOJA,
    ajustes: new Map(),
    fornecedores: new Map(),
  };
}

/** Peças abaixo do mínimo (sem preço, sem venda: a lista usa o estoque mínimo). */
function dadosComPecas(ids: string[], saldos: Record<string, number> = {}): DadosDaSugestao {
  return {
    ...dadosVazios(),
    pecas: ids.map((id) => ({
      id,
      descricao: `Peça ${id}`,
      unidade: "UN",
      estoque_minimo: 10,
      ativo: true,
      preco_venda: 100,
      criado_em: "2025-01-01T12:00:00.000Z",
    })),
    saldos: new Map(ids.map((id, i) => [id, saldos[id] ?? i + 1])),
  };
}

const SETE = ["a", "b", "c", "d", "e", "f", "g"];
const CHAVE_VISTO = "ssace:central:compra-vista:loja-a";

let operador: Partial<Operador> = {};
let lojaAtual = { id: "loja-a", nome: "Loja Centro" };
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual }),
}));

const { CentralDoDia } = await import("./CentralDoDia");

function LocalAtual() {
  const l = useLocation();
  return <p data-testid="local">{l.pathname + JSON.stringify(l.state)}</p>;
}

function montar(
  props: {
    ordens?: OrdemServico[];
    dadosIncompletos?: boolean;
    contasPagar?: ContaPagar[];
    movimentos?: MovimentoCaixa[];
  } = {},
) {
  render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route
          path="/"
          element={
            <CentralDoDia
              ordens={props.ordens ?? []}
              contasPagar={props.contasPagar ?? []}
              movimentos={props.movimentos ?? []}
              clientes={[]}
              dadosIncompletos={props.dadosIncompletos}
            />
          }
        />
        <Route path="*" element={<LocalAtual />} />
      </Routes>
    </MemoryRouter>,
  );
}

function montarComRerender() {
  // Árvore nova a cada chamada: o React ignora um elemento idêntico ao anterior.
  const arvore = () => (
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route
          path="/"
          element={<CentralDoDia ordens={[]} contasPagar={[]} movimentos={[]} clientes={[]} />}
        />
        <Route path="*" element={<LocalAtual />} />
      </Routes>
    </MemoryRouter>
  );
  const r = render(arvore());
  return { rerender: () => r.rerender(arvore()) };
}

const MODULOS_DA_CENTRAL = [
  "notas_fiscais",
  "caixa",
  "contas_receber",
  "ordens_servico",
  "contas_pagar",
  "estoque",
];

beforeEach(() => {
  // Dia 20: fora da janela do pacote da contabilidade (dia 1 ao 10).
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 20, 12, 0, 0));
  vi.clearAllMocks();
  lojaAtual = { id: "loja-a", nome: "Loja Centro" };
  listarNotasComErro.mockResolvedValue([]);
  listarFechamentosCaixa.mockResolvedValue([]);
  listarContasReceber.mockResolvedValue([]);
  carregarDadosDaSugestao.mockResolvedValue(dadosVazios());
  localStorage.clear();
  listarModelosWhatsapp.mockResolvedValue({});
  buscarContatoContabilidade.mockResolvedValue(null);
  listarNotasDoMesParaPacote.mockResolvedValue([]);
  gerarPacoteContabilidade.mockResolvedValue({ semPdf: 0, baixado: true });
  abrirConversaWhatsapp.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("CentralDoDia", () => {
  it("sem nenhum módulo dela, a central nem aparece e nada é pedido ao banco", async () => {
    operador = { id: "op", admin: false, permissoes: ["clientes"] };
    montar();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Central do dia")).toBeNull();
    expect(listarNotasComErro).not.toHaveBeenCalled();
    expect(listarContasReceber).not.toHaveBeenCalled();
    expect(carregarDadosDaSugestao).not.toHaveBeenCalled();
    expect(listarFechamentosCaixa).not.toHaveBeenCalled();
  });

  it("só com OS: não pede notas, caixa, contas nem estoque, e a lista vazia diz que é parcial", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico"] };
    montar();
    expect(
      await screen.findByText("Nada pendente hoje nas áreas que você pode ver."),
    ).toBeInTheDocument();
    expect(listarNotasComErro).not.toHaveBeenCalled();
    expect(listarFechamentosCaixa).not.toHaveBeenCalled();
    expect(listarContasReceber).not.toHaveBeenCalled();
    expect(carregarDadosDaSugestao).not.toHaveBeenCalled();
  });

  it("com todos os módulos e nada pendente, diz 'Nada pendente hoje.'", async () => {
    // Sem o Estoque o cartão de compra nem existe; o vazio dele está nos testes do cartão.
    operador = {
      id: "op",
      admin: false,
      permissoes: MODULOS_DA_CENTRAL.filter((m) => m !== "estoque") as Operador["permissoes"],
    };
    montar();
    expect(await screen.findByText("Nada pendente hoje nas áreas que você pode ver.")).toBeInTheDocument();
    expect(listarContasReceber).toHaveBeenCalledWith("loja-a");
  });

  it("se o Início não carregou, não diz 'nada pendente': avisa que pode faltar coisa", async () => {
    operador = { id: "op", admin: true, permissoes: [] };
    montar({ dadosIncompletos: true });
    expect(await screen.findByText(/esta lista pode estar faltando coisa/)).toBeInTheDocument();
    expect(screen.queryByText(/Nada pendente hoje/)).toBeNull();
  });

  it("OS parada: o botão abre a própria OS", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico"] };
    const parada = {
      id: "os-9",
      numero: 9,
      tipo: "os",
      status: "em_andamento",
      data_abertura: new Date(2026, 10, 10, 9, 0, 0).toISOString(),
      data_fechamento: null,
      cliente: { nome: "Ana" },
      veiculo: null,
      itens: [],
    } as unknown as OrdemServico;
    montar({ ordens: [parada] });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Abrir a OS" }));
    await waitFor(() =>
      expect(screen.getByTestId("local")).toHaveTextContent('/ordens-servico{"abrirOrdemId":"os-9"}'),
    );
  });

  // #856: cada botão abre o item exato, não só a tela (o pedido vai no
  // `state`; quem lê é a tela de destino).
  describe("os botões abrem o item exato (#856)", () => {
    it("conta a receber vencida: Receber leva o id da conta", async () => {
      operador = { id: "op", admin: false, permissoes: ["contas_receber"] };
      listarContasReceber.mockResolvedValue([
        { id: "cr-7", descricao: "TESTE 856", valor: 50, vencimento: "2026-11-19", status: "pendente", cliente: { nome: "Ana" } },
      ]);
      montar();
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: "Receber" }));
      await waitFor(() =>
        expect(screen.getByTestId("local")).toHaveTextContent('/contas-receber{"receberContaId":"cr-7"}'),
      );
    });

    it("conta a pagar vencendo: Pagar leva o id da conta", async () => {
      operador = { id: "op", admin: false, permissoes: ["contas_pagar"] };
      montar({
        contasPagar: [
          { id: "cp-3", descricao: "Aluguel", valor: 900, vencimento: "2026-11-20", status: "pendente" } as ContaPagar,
        ],
      });
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: "Pagar" }));
      await waitFor(() =>
        expect(screen.getByTestId("local")).toHaveTextContent('/contas-pagar{"pagarContaId":"cp-3"}'),
      );
    });

    it("caixa sem fechar: Fechar o caixa leva o dia que ficou aberto", async () => {
      operador = { id: "op", admin: false, permissoes: ["caixa"] };
      montar({
        movimentos: [
          {
            id: "m1", loja_id: "loja-a", data: new Date(2026, 10, 18, 15, 0).toISOString(), ordem_servico_id: null,
            tipo: "entrada", forma_pagamento: "pix", valor: 10, descricao: "x", categoria_id: null,
          } as MovimentoCaixa,
        ],
      });
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: "Fechar o caixa" }));
      await waitFor(() =>
        expect(screen.getByTestId("local")).toHaveTextContent('/caixa{"fecharCaixaDia":"2026-11-18"}'),
      );
    });

    it("nota com problema: Ver a nota leva o id e o tipo (pra abrir na aba certa)", async () => {
      operador = { id: "op", admin: false, permissoes: ["notas_fiscais"] };
      listarNotasComErro.mockResolvedValue([
        {
          id: "nf-4", tipo: "nfse", status: "erro_autorizacao", origem: "automatica", numero: "12",
          nome_arquivo: "nf-4.xml", competencia: "2026-11-01", criado_em: "2026-11-19T12:00:00Z",
        },
      ]);
      montar();
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: "Ver a nota" }));
      await waitFor(() =>
        expect(screen.getByTestId("local")).toHaveTextContent(
          '/notas-fiscais{"verNotaId":"nf-4","tipoDaNota":"nfse"}',
        ),
      );
    });
  });

  describe("o cartão de destaque (visual novo, tarefa 4)", () => {
    function osParada(n: number) {
      return {
        id: `os-${n}`,
        numero: n,
        tipo: "os",
        status: "em_andamento",
        data_abertura: new Date(2026, 10, 10, 9, 0, 0).toISOString(),
        data_fechamento: null,
        cliente: { nome: `Cliente ${n}` },
        veiculo: null,
        itens: [],
      } as unknown as OrdemServico;
    }

    it("zero itens: a capa diz 'Tudo em dia', sem número", async () => {
      operador = { id: "op", admin: false, permissoes: [...MODULOS_DA_CENTRAL] as Operador["permissoes"] };
      montar();
      // Com o Estoque, o que sobra na lista é o cartão de compra dizendo que não há o que comprar.
      await screen.findByText(/Ainda tenho pouco histórico de venda/);
      expect(screen.getByText("Tudo em dia")).toBeInTheDocument();
      expect(document.querySelector("[data-total-da-central]")).toBeNull();
    });

    it("com só parte dos módulos e nada pendente, a capa não afirma 'Tudo em dia'", async () => {
      operador = { id: "op", admin: false, permissoes: ["ordens_servico"] };
      montar();
      await screen.findByText("Nada pendente hoje nas áreas que você pode ver.");
      expect(screen.queryByText("Tudo em dia")).toBeNull();
      expect(document.querySelector("[data-capa-central]")).toHaveTextContent("Nada pendente");
    });

    it("a capa diz o total e cada linha tem um selo com palavra", async () => {
      operador = { id: "op", admin: false, permissoes: ["ordens_servico"] };
      montar({ ordens: [osParada(1), osParada(2), osParada(3)] });
      await screen.findAllByRole("button", { name: "Abrir a OS" });
      expect(document.querySelector("[data-total-da-central]")).toHaveTextContent("3");
      expect(screen.getByText(/coisas pedem a sua atenção hoje/)).toBeInTheDocument();
      const linhas = document.querySelectorAll("[data-linha-da-central]");
      expect(linhas).toHaveLength(3);
      for (const linha of linhas) {
        expect(linha.querySelector("[data-selo]")).toHaveTextContent("Parada");
      }
    });

    it("com 1 item ou com 15, o cartão tem a mesma altura (4 linhas) e a capa diz o total", async () => {
      operador = { id: "op", admin: false, permissoes: ["ordens_servico"] };
      montar({ ordens: [osParada(1)] });
      await screen.findByRole("button", { name: "Abrir a OS" });
      const alturaCom1 = (document.querySelector("[data-capa-central]") as HTMLElement).style.minHeight;
      expect(screen.getByText(/coisa pede a sua atenção hoje/)).toBeInTheDocument();
      cleanup();

      montar({ ordens: Array.from({ length: 15 }, (_, i) => osParada(i + 1)) });
      await screen.findAllByRole("button", { name: "Abrir a OS" });
      const alturaCom15 = (document.querySelector("[data-capa-central]") as HTMLElement).style.minHeight;
      expect(alturaCom15).toBe(alturaCom1);
      expect(alturaCom15).toBe("224px");
      // O limite por tipo (5 linhas + "e mais 10") continua valendo: a regra não mudou.
      expect(document.querySelectorAll("[data-linha-da-central]")).toHaveLength(5);
      expect(document.querySelector("[data-total-da-central]")).toHaveTextContent("15");
    });
  });

  describe("o cartão 'O que comprar esta semana' (#1103)", () => {
    const TODOS_COM_FORNECEDORES = [...MODULOS_DA_CENTRAL, "fornecedores"] as Operador["permissoes"];
    const comEstoque = () => {
      operador = { id: "op", admin: false, permissoes: ["estoque"] };
    };
    const titulo = () => screen.findByRole("heading", { name: "O que comprar esta semana" });

    it("mostra as 5 primeiras peças, o 'e mais 2' e nenhuma linha 'Estoque baixo'", async () => {
      comEstoque();
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(SETE));
      montar();
      await titulo();
      expect(carregarDadosDaSugestao).toHaveBeenCalledWith("loja-a", "2026-11-20");
      const itens = document.querySelectorAll("[data-item-de-compra]");
      expect(itens).toHaveLength(5);
      expect(screen.getByText("e mais 2")).toBeInTheDocument();
      expect(screen.queryByText(/Estoque baixo/)).toBeNull();
      expect(screen.queryByText("Baixo")).toBeNull();
      // Cada item: nome, o cinza "tem N" e o "comprar N" em destaque.
      const primeiro = itens[0] as HTMLElement;
      expect(primeiro).toHaveTextContent(/Peça [a-g]/);
      expect(primeiro.textContent).toMatch(/tem \d/);
      expect(primeiro.textContent).toMatch(/comprar \d/);
    });

    it("conta o cartão no total da capa (1), e não as peças", async () => {
      comEstoque();
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(SETE));
      montar();
      await titulo();
      expect(document.querySelector("[data-total-da-central]")).toHaveTextContent("1");
    });

    it("marca só a peça zerada e vendendo, com a palavra 'Zerado', e diz há quantos dias", async () => {
      comEstoque();
      const dados = dadosComPecas(["z", "n"], { z: 0, n: 3 });
      dados.movimentos = [
        { peca_id: "z", tipo: "saida", motivo: "venda", quantidade: 2, criado_em: new Date(2026, 10, 17, 12).toISOString() },
      ];
      carregarDadosDaSugestao.mockResolvedValue(dados);
      montar();
      await titulo();
      const itens = document.querySelectorAll("[data-item-de-compra]");
      expect(itens[0]).toHaveTextContent("Peça z");
      expect(itens[0].querySelector("[data-selo]")).toHaveTextContent("Zerado");
      expect(itens[0]).toHaveTextContent("zerado há 3 dias");
      expect(itens[1].querySelector("[data-selo]")).toBeNull();
    });

    it("vazio: o texto da issue, sem botão 'Visto'", async () => {
      comEstoque();
      carregarDadosDaSugestao.mockResolvedValue({
        ...dadosVazios(),
        movimentos: [
          { peca_id: "x", tipo: "saida", motivo: "venda", quantidade: 1, criado_em: new Date(2026, 10, 1, 12).toISOString() },
        ],
      });
      montar();
      expect(
        await screen.findByText("Nada pra comprar esta semana. Tudo cobre a próxima entrega."),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Visto" })).toBeNull();
      // Só com o Estoque a pessoa não vê a loja inteira: a capa não afirma "Tudo em dia".
      expect(document.querySelector("[data-capa-central]")).toHaveTextContent("Nada pendente");
      expect(document.querySelector("[data-total-da-central]")).toBeNull();
    });

    it("pouco histórico, sem itens: avisa que usa o estoque mínimo, não que 'tudo cobre'", async () => {
      comEstoque();
      montar();
      expect(
        await screen.findByText("Ainda tenho pouco histórico de venda; por enquanto uso o estoque mínimo."),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Tudo cobre a próxima entrega/)).toBeNull();
    });

    it("pouco histórico, com itens: a frase vira nota pequena e os itens continuam", async () => {
      comEstoque();
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(["a", "b"]));
      montar();
      await titulo();
      expect(screen.getByText(/Ainda tenho pouco histórico de venda/)).toBeInTheDocument();
      expect(document.querySelectorAll("[data-item-de-compra]")).toHaveLength(2);
    });

    it("carregando: esqueleto no tamanho do cartão cheio, sem dizer 'nada', e o resto da central não espera", async () => {
      operador = { id: "op", admin: false, permissoes: ["estoque", "ordens_servico"] };
      carregarDadosDaSugestao.mockReturnValue(new Promise(() => {}));
      const parada = {
        id: "os-9", numero: 9, tipo: "os", status: "em_andamento",
        data_abertura: new Date(2026, 10, 10, 9, 0, 0).toISOString(),
        data_fechamento: null, cliente: { nome: "Ana" }, veiculo: null, itens: [],
      } as unknown as OrdemServico;
      montar({ ordens: [parada] });
      // A OS parada já aparece enquanto a compra ainda carrega.
      expect(await screen.findByRole("button", { name: "Abrir a OS" })).toBeInTheDocument();
      const esqueleto = document.querySelector("[data-cartao-de-compra-carregando]") as HTMLElement;
      expect(esqueleto).not.toBeNull();
      expect(esqueleto.getAttribute("aria-busy")).toBe("true");
      expect(esqueleto.querySelectorAll("[data-esqueleto-do-item]")).toHaveLength(5);
      expect(screen.queryByText(/Nada pra comprar/)).toBeNull();
      expect(screen.queryByText(/pouco histórico/)).toBeNull();
      // Carregando não entra na conta da capa: só a OS conta.
      expect(document.querySelector("[data-total-da-central]")).toHaveTextContent("1");
    });

    it("erro de leitura: só o erro e 'Tentar de novo', nunca 'Nada pra comprar'; tentar de novo recarrega", async () => {
      comEstoque();
      carregarDadosDaSugestao.mockRejectedValueOnce(new Error("Failed to fetch"));
      montar();
      const botao = await screen.findByRole("button", { name: "Tentar de novo" });
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.queryByText(/Nada pra comprar/)).toBeNull();
      expect(screen.queryByText(/pouco histórico/)).toBeNull();
      expect(screen.queryByRole("button", { name: "Ver a lista" })).toBeNull();
      expect(screen.queryByText("Tudo em dia")).toBeNull();

      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(["a"]));
      const user = userEvent.setup();
      await user.click(botao);
      await titulo();
      expect(carregarDadosDaSugestao).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("button", { name: "Tentar de novo" })).toBeNull();
    });

    it("sem o módulo Estoque, o cartão não aparece e a compra nem é lida", async () => {
      operador = { id: "op", admin: false, permissoes: ["ordens_servico", "caixa"] };
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(SETE));
      montar();
      await screen.findByText("Nada pendente hoje nas áreas que você pode ver.");
      expect(screen.queryByRole("heading", { name: "O que comprar esta semana" })).toBeNull();
      expect(carregarDadosDaSugestao).not.toHaveBeenCalled();
    });

    it("'Visto' esconde o cartão; com peça nova na lista ele volta", async () => {
      comEstoque();
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(SETE));
      montar();
      const user = userEvent.setup();
      await titulo();
      await user.click(screen.getByRole("button", { name: "Visto" }));
      await waitFor(() => expect(screen.queryByRole("heading", { name: "O que comprar esta semana" })).toBeNull());
      expect(JSON.parse(localStorage.getItem(CHAVE_VISTO) ?? "null")).toEqual(
        expect.arrayContaining(SETE),
      );
      cleanup();

      // Abre de novo com a mesma lista: continua escondido.
      montar();
      await screen.findByText("Nada pendente hoje nas áreas que você pode ver.");
      expect(screen.queryByRole("heading", { name: "O que comprar esta semana" })).toBeNull();
      cleanup();

      // Entrou uma peça nova na lista: volta.
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas([...SETE, "h"]));
      montar();
      await titulo();
    });

    it("o 'Visto' esquece a peça comprada: se ela zerar de novo, o cartão volta (revisão)", async () => {
      comEstoque();
      localStorage.setItem(CHAVE_VISTO, JSON.stringify(SETE));
      // Comprou tudo: a lista fica vazia e o que estava guardado é apagado.
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas([]));
      montar();
      await waitFor(() => expect(localStorage.getItem(CHAVE_VISTO)).toBeNull());
      cleanup();

      // Dias depois, uma das peças vistas volta pra lista: é peça nova.
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas([SETE[0]]));
      montar();
      await titulo();
    });

    it("depois do 'Visto', o foco vai pro título da Central, não se perde", async () => {
      comEstoque();
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(SETE));
      montar();
      await titulo();
      await userEvent.setup().click(screen.getByRole("button", { name: "Visto" }));
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Central do dia" })),
      );
    });

    it("o 'Visto' é por loja: o da loja A não esconde o da loja B", async () => {
      comEstoque();
      localStorage.setItem(CHAVE_VISTO, JSON.stringify(SETE));
      lojaAtual = { id: "loja-b", nome: "Loja B" };
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(SETE));
      montar();
      await titulo();
    });

    it("não conseguiu ler o que ficou guardado: o cartão aparece", async () => {
      comEstoque();
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(SETE));
      const leitura = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("bloqueado");
      });
      try {
        montar();
        await titulo();
      } finally {
        leitura.mockRestore();
      }
    });

    it("lixo guardado no lugar da lista de vistos: o cartão aparece", async () => {
      comEstoque();
      localStorage.setItem(CHAVE_VISTO, "{não é lista");
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(SETE));
      montar();
      await titulo();
    });

    it("não conseguiu guardar o 'Visto': ainda assim esconde nesta sessão, sem quebrar", async () => {
      comEstoque();
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(["a"]));
      montar();
      await titulo();
      const escrita = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("cheio");
      });
      try {
        await userEvent.setup().click(screen.getByRole("button", { name: "Visto" }));
        await waitFor(() => expect(screen.queryByRole("heading", { name: "O que comprar esta semana" })).toBeNull());
      } finally {
        escrita.mockRestore();
      }
    });

    it("'Ver a lista' com Fornecedores abre direto Estoque > Comprar", async () => {
      operador = { id: "op", admin: false, permissoes: TODOS_COM_FORNECEDORES };
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(SETE));
      montar();
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: "Ver a lista" }));
      await waitFor(() =>
        expect(screen.getByTestId("local")).toHaveTextContent('/estoque{"vista":"comprar"}'),
      );
    });

    it("'Ver a lista' sem Fornecedores leva ao Estoque; é um botão só", async () => {
      comEstoque();
      carregarDadosDaSugestao.mockResolvedValue(dadosComPecas(SETE));
      montar();
      const user = userEvent.setup();
      const botoes = await screen.findAllByRole("button", { name: "Ver a lista" });
      expect(botoes).toHaveLength(1);
      await user.click(botoes[0]);
      await waitFor(() => expect(screen.getByTestId("local")).toHaveTextContent("/estoque"));
    });

    it("a resposta atrasada da loja anterior não aparece na loja nova", async () => {
      comEstoque();
      let entregarDaLojaA: (d: DadosDaSugestao) => void = () => {};
      carregarDadosDaSugestao.mockImplementation((lojaId: string) =>
        lojaId === "loja-a"
          ? new Promise((resolve) => {
              entregarDaLojaA = resolve;
            })
          : Promise.resolve(dadosComPecas(["b1"])),
      );
      const { rerender } = montarComRerender();
      await waitFor(() => expect(carregarDadosDaSugestao).toHaveBeenCalledWith("loja-a", expect.any(String)));
      lojaAtual = { id: "loja-b", nome: "Loja B" };
      rerender();
      await screen.findByText("Peça b1");
      entregarDaLojaA(dadosComPecas(["a1"]));
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.queryByText("Peça a1")).toBeNull();
      expect(screen.getByText("Peça b1")).toBeInTheDocument();
    });
  });
});

describe("CentralDoDia: pacote da contabilidade (#383)", () => {
  const linhaDasNotas = () => screen.findByText("Pacote da contabilidade: as notas de outubro");

  beforeEach(() => {
    // Dia 5 de novembro: o pacote de outubro está na janela (dia 1 ao 7).
    vi.setSystemTime(new Date(2026, 10, 5, 12, 0, 0));
    operador = { id: "op-1", admin: true, permissoes: [] };
  });

  it("com contato com WhatsApp: tem Gerar o pacote e Abrir conversa", async () => {
    buscarContatoContabilidade.mockResolvedValue({ nome: "Marta", whatsapp: "11900000000", email: null });
    montar();
    await linhaDasNotas();
    expect(await screen.findByRole("button", { name: "Abrir conversa" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gerar o pacote" })).toBeInTheDocument();
    expect(screen.queryByText("cadastrar o WhatsApp do contador")).toBeNull();
    expect(buscarContatoContabilidade).toHaveBeenCalledTimes(1);
    expect(buscarContatoContabilidade).toHaveBeenCalledWith("loja-a");
  });

  it("a linha do extrato continua sem botão", async () => {
    buscarContatoContabilidade.mockResolvedValue({ nome: "Marta", whatsapp: "11900000000", email: null });
    montar();
    await linhaDasNotas();
    await screen.findByRole("button", { name: "Abrir conversa" });
    const linha = screen.getByText("Pacote da contabilidade: o extrato de outubro").closest("li")!;
    expect(linha.querySelectorAll("button")).toHaveLength(0);
  });

  it("sem contato: o link leva a Configurações e não há Abrir conversa", async () => {
    montar();
    await linhaDasNotas();
    const user = userEvent.setup();
    expect(screen.queryByRole("button", { name: "Abrir conversa" })).toBeNull();
    await user.click(await screen.findByRole("button", { name: "cadastrar o WhatsApp do contador" }));
    await waitFor(() => expect(screen.getByTestId("local")).toHaveTextContent("/configuracoes"));
  });

  it("quem não é admin não vê o link (Configurações só abre pra admin)", async () => {
    operador = { id: "op-2", admin: false, permissoes: ["notas_fiscais"] };
    montar();
    await linhaDasNotas();
    await screen.findByRole("button", { name: "Gerar o pacote" });
    await waitFor(() => expect(buscarContatoContabilidade).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: /cadastrar o/ })).toBeNull();
  });

  it("troca de loja no meio do pacote: a loja nova não herda o andamento nem o aviso", async () => {
    let progresso: ((f: number, t: number) => void) | undefined;
    let terminar!: (v: { semPdf: number; baixado: boolean }) => void;
    gerarPacoteContabilidade.mockImplementation(
      (a: { aoProgredir: (f: number, t: number) => void }) => {
        progresso = a.aoProgredir;
        return new Promise((r) => (terminar = r));
      },
    );
    const { rerender } = montarComRerender();
    await linhaDasNotas();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Gerar o pacote" }));
    await waitFor(() => expect(gerarPacoteContabilidade).toHaveBeenCalled());
    progresso!(1, 3);
    await screen.findByRole("button", { name: "Buscando PDF 1 de 3…" });

    lojaAtual = { id: "loja-b", nome: "Loja Sul" };
    rerender();
    await linhaDasNotas();
    expect(await screen.findByRole("button", { name: "Gerar o pacote" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /Buscando PDF/ })).toBeNull();

    terminar({ semPdf: 0, baixado: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Pacote baixado.")).toBeNull();
    expect(screen.getByRole("button", { name: "Gerar o pacote" })).toBeEnabled();
  });

  it("troca de loja no meio do pacote: o pacote é da loja do clique e não baixa depois da troca", async () => {
    let opcoes!: { loja: { id: string; nome: string }; aindaValido?: () => boolean };
    let terminar!: (v: { semPdf: number; baixado: boolean }) => void;
    gerarPacoteContabilidade.mockImplementation((a: typeof opcoes) => {
      opcoes = a;
      return new Promise((r) => (terminar = r));
    });
    const { rerender } = montarComRerender();
    await linhaDasNotas();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Gerar o pacote" }));
    await waitFor(() => expect(gerarPacoteContabilidade).toHaveBeenCalled());

    // O nome e o id vão juntos: o nome entra no .zip e no LEIA-ME.
    expect(opcoes.loja).toEqual({ id: "loja-a", nome: "Loja Centro" });
    // Ainda na loja A: pode baixar.
    expect(opcoes.aindaValido?.()).toBe(true);

    lojaAtual = { id: "loja-b", nome: "Loja Sul" };
    rerender();
    await linhaDasNotas();
    // Na loja B: o pacote da A, que ainda está buscando PDF, não baixa mais.
    expect(opcoes.aindaValido?.()).toBe(false);

    terminar({ semPdf: 0, baixado: false });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Pacote baixado.")).toBeNull();
  });

  it("contato só com e-mail: também mostra o link, sem Abrir conversa", async () => {
    buscarContatoContabilidade.mockResolvedValue({ nome: "Marta", whatsapp: null, email: "m@exemplo.com" });
    montar();
    await linhaDasNotas();
    expect(await screen.findByRole("button", { name: "cadastrar o WhatsApp do contador" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Abrir conversa" })).toBeNull();
  });

  it("Gerar o pacote usa o mês anterior (2026-10) e mostra o progresso", async () => {
    const notas = [{ id: "n1" }];
    listarNotasDoMesParaPacote.mockResolvedValue(notas);
    let progresso: ((f: number, t: number) => void) | undefined;
    let terminar!: (v: { semPdf: number; baixado: boolean }) => void;
    gerarPacoteContabilidade.mockImplementation(
      (a: { aoProgredir: (f: number, t: number) => void }) => {
        progresso = a.aoProgredir;
        return new Promise((r) => (terminar = r));
      },
    );
    montar();
    await linhaDasNotas();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Gerar o pacote" }));
    await waitFor(() => expect(listarNotasDoMesParaPacote).toHaveBeenCalledWith("loja-a", "2026-10"));
    await waitFor(() =>
      expect(gerarPacoteContabilidade).toHaveBeenCalledWith(
        expect.objectContaining({ notas, mes: "2026-10" }),
      ),
    );
    progresso!(1, 3);
    expect(await screen.findByRole("button", { name: "Buscando PDF 1 de 3…" })).toBeDisabled();
    terminar({ semPdf: 0, baixado: true });
    expect(await screen.findByText("Pacote baixado.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gerar o pacote" })).toBeEnabled();
  });

  it("mostra em português o erro de quando não há nota no mês", async () => {
    gerarPacoteContabilidade.mockRejectedValue(new Error("Não há nota fiscal em outubro de 2026."));
    montar();
    await linhaDasNotas();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Gerar o pacote" }));
    expect(await screen.findByText("Não há nota fiscal em outubro de 2026.")).toBeInTheDocument();
  });

  it("Abrir conversa: abre o WhatsApp com o modelo preenchido e registra a abertura", async () => {
    buscarContatoContabilidade.mockResolvedValue({ nome: "Marta", whatsapp: "11900000000", email: null });
    montar();
    await linhaDasNotas();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Abrir conversa" }));
    await waitFor(() => expect(abrirConversaWhatsapp).toHaveBeenCalledTimes(1));
    expect(abrirConversaWhatsapp).toHaveBeenCalledWith(
      "11900000000",
      "Oi, Marta! Aqui é da Loja Centro. Segue o pacote das notas de outubro de 2026 (XML e PDF). " +
        "O extrato do banco eu mando até o dia 10. Qualquer coisa, é só chamar.",
    );
    await waitFor(() =>
      expect(registrarMensagemAberta).toHaveBeenCalledWith(
        "loja-a",
        "contabilidade",
        "2026-10",
        "11900000000",
        "op-1",
      ),
    );
  });

  it("usa o texto que a loja editou no modelo contabilidade (mesmo só com Notas fiscais)", async () => {
    operador = { id: "op-1", admin: false, permissoes: ["notas_fiscais"] };
    listarModelosWhatsapp.mockResolvedValue({ contabilidade: "Bom dia {contador}, notas de {mes}." });
    buscarContatoContabilidade.mockResolvedValue({ nome: "Marta", whatsapp: "11900000000", email: null });
    montar();
    await linhaDasNotas();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Abrir conversa" }));
    await waitFor(() =>
      expect(abrirConversaWhatsapp).toHaveBeenCalledWith("11900000000", "Bom dia Marta, notas de outubro de 2026."),
    );
  });

  it("fora da janela (dia 20) não busca o contato", async () => {
    vi.setSystemTime(new Date(2026, 10, 20, 12, 0, 0));
    montar();
    // Admin tem o Estoque: sobra só o cartão de compra, sem histórico de venda.
    await screen.findByText(/Ainda tenho pouco histórico de venda/);
    expect(buscarContatoContabilidade).not.toHaveBeenCalled();
  });
});
