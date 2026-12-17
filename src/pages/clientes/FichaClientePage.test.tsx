// @vitest-environment jsdom
/**
 * Teste de TELA da ficha do cliente (#393).
 *
 * As contas estão em schemas/fichaCliente.test.ts, e "cada consulta só com o
 * módulo dela" em lib/fichaCliente.test.ts. O que só a tela prova: que ela
 * pede à leitura só o que a pessoa pode ver, que sem o módulo aparece "—" com
 * a frase (nunca "R$ 0,00"), e que o nome do cliente nas listas abre a ficha.
 */
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, within } from "@/testes/tela";
import type { FichaDoCliente } from "@/lib/fichaCliente";
import type { Operador } from "@/types/operador";
import { CLIENTE_CONSUMIDOR_ID } from "@/types/cliente";

const buscarFichaDoCliente = vi.fn();
vi.mock("@/lib/fichaCliente", () => ({
  buscarFichaDoCliente: (...a: unknown[]) => buscarFichaDoCliente(...a),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

const LOJA_A = { id: "loja-a", nome: "Loja Centro", cidade: null, uf: null, ativo: true, criado_em: "" };
const LOJA_B = { id: "loja-b", nome: "Loja Vila", cidade: null, uf: null, ativo: true, criado_em: "" };

let operador: Partial<Operador> = { id: "op", admin: true, permissoes: [] };
let podeAbrirNaLista = true;
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual: LOJA_A, lojasDisponiveis: [LOJA_A, LOJA_B] }),
}));

const { FichaClientePage } = await import("./FichaClientePage");
const { LinkCliente } = await import("@/components/LinkCliente");

function diaHa(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  d.setHours(15, 0, 0, 0);
  return d.toISOString();
}

function diaDeCalendario(diasAFrente: number): string {
  const d = new Date();
  d.setDate(d.getDate() + diasAFrente);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const item = (preco: number) => ({
  id: `i-${preco}`,
  tipo: "servico" as const,
  peca_id: null,
  descricao: "Alinhamento",
  quantidade: 1,
  preco_unitario: preco,
  desconto: 0,
});

const os3 = {
  id: "os3",
  numero: 3,
  tipo: "os" as const,
  loja_id: "loja-a",
  cliente_id: "c1",
  status: "faturada" as const,
  km_entrada: 50000,
  data_abertura: diaHa(40),
  data_fechamento: diaHa(40),
  forma_pagamento: "Pix",
  parcelas: 1,
  placa: "ABC1D23",
  itens: [item(250)],
};

const os4 = {
  ...os3,
  id: "os4",
  numero: 4,
  data_abertura: diaHa(10),
  data_fechamento: diaHa(10),
  forma_pagamento: "Cartão de crédito",
  parcelas: 3,
  itens: [item(480)],
};

function ficha(campos: Partial<FichaDoCliente> = {}): FichaDoCliente {
  return {
    cliente: { id: "c1", nome: "Carlos Eduardo Lima", telefone: "(16) 99000-1122" },
    veiculos: [{ id: "v1", placa: "ABC1D23" }],
    ordens: [os3, os4],
    contas: [
      {
        id: "cr4",
        loja_id: "loja-a",
        ordem_servico_id: "os4",
        descricao: "Faturamento da OS 4",
        valor: 480,
        vencimento: diaDeCalendario(-2),
        status: "pendente",
        data_recebimento: null,
      },
      {
        id: "cr9",
        loja_id: "loja-a",
        ordem_servico_id: null,
        descricao: "Conta lançada à mão",
        valor: 70,
        vencimento: diaDeCalendario(15),
        status: "pendente",
        data_recebimento: null,
      },
    ],
    ...campos,
  };
}

function OndeEstou() {
  const local = useLocation();
  return (
    <p>
      Fui pra {local.pathname}, abrir: {(local.state as { abrirOrdemId?: string } | null)?.abrirOrdemId}
      {(local.state as { voltarAoFechar?: boolean } | null)?.voltarAoFechar ? ", voltar pra ficha" : ""}
    </p>
  );
}

function EmClientes() {
  const local = useLocation();
  return <p>Em Clientes, editar: {(local.state as { editarClienteId?: string } | null)?.editarClienteId}</p>;
}

function montar(rota = "/clientes/c1") {
  return render(
    <MemoryRouter initialEntries={[rota]}>
      <Routes>
        <Route path="/clientes/:id" element={<FichaClientePage />} />
        <Route path="/ordens-servico" element={<OndeEstou />} />
        <Route path="/veiculos/:id" element={<OndeEstou />} />
        <Route path="/clientes" element={<EmClientes />} />
        <Route
          path="/lista"
          element={
            <div onClick={() => (window as unknown as { cliqueNaLinha: boolean }).cliqueNaLinha = true}>
              <span>
                <LinkCliente clienteId="c1" nome="Carlos Eduardo Lima" podeAbrir={podeAbrirNaLista} />
              </span>
              <span>
                <LinkCliente clienteId="00000000-0000-0000-0000-00000000c000" nome="Consumidor" podeAbrir />
              </span>
            </div>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  operador = { id: "op", admin: true, permissoes: [] };
  podeAbrirNaLista = true;
  buscarFichaDoCliente.mockReset();
});

/** A seção de uma lista do perfil, pelo título ("O que comprou"). */
function secao(titulo: RegExp | string): HTMLElement {
  return screen.getByRole("heading", { name: titulo }).closest("section") as HTMLElement;
}

/** O cartão de um número do perfil, pelo rótulo ("Deve"). */
function cartao(rotulo: string): HTMLElement {
  return screen.getByRole("group", { name: rotulo });
}

function linhas(sec: HTMLElement): HTMLElement[] {
  return within(sec).getAllByRole("listitem");
}

/** `n` OS faturadas, a mais nova primeiro (OS 101 há 1 dia, OS 102 há 2...). */
function muitasOrdens(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    ...os3,
    id: `os-${101 + i}`,
    numero: 101 + i,
    data_abertura: diaHa(i + 1),
    data_fechamento: diaHa(i + 1),
  }));
}

describe("FichaClientePage", () => {
  it("com todos os módulos: o total comprado em destaque, o que deve (com o atraso) e o que comprou", async () => {
    buscarFichaDoCliente.mockResolvedValue(ficha());
    montar();

    expect(await screen.findByRole("heading", { name: "Carlos Eduardo Lima" })).toBeInTheDocument();
    expect(buscarFichaDoCliente).toHaveBeenCalledWith("c1", {
      clientes: true,
      ordens: true,
      contasReceber: true,
    });
    // O número grande é o total comprado (250 + 480), com a quantidade de compras ao lado.
    const total = cartao("Total comprado");
    expect(within(total).getByText("R$ 730,00")).toBeInTheDocument();
    expect(within(total).getByText("em 2 compras faturadas")).toBeInTheDocument();
    // deve 480 + 70; atrasada só a da OS 4
    const deve = cartao("Deve");
    expect(within(deve).getByText("R$ 550,00")).toBeInTheDocument();
    expect(within(deve).getByText("R$ 480,00 atrasado")).toBeInTheDocument();
    const lista = secao("O que deve");
    expect(within(lista).getByText("Atrasada")).toBeInTheDocument();
    expect(within(lista).getByText("Pendente")).toBeInTheDocument();
    // O aviso é um selo com palavra e ícone (regra 4 do visual novo), e a cor
    // acompanha o que a palavra diz: atrasada é problema, pendente é atenção;
    // o status da OS faturada é "certo".
    expect(within(lista).getByText("Atrasada").closest("[data-selo]")).toHaveAttribute("data-selo", "perigo");
    expect(within(lista).getByText("Pendente").closest("[data-selo]")).toHaveAttribute("data-selo", "atencao");
    expect(screen.getAllByText("Faturada")[0].closest("[data-selo]")).toHaveAttribute("data-selo", "ok");
    // de apoio: a última visita e os veículos
    expect(within(cartao("Última visita")).getByText(/há 10 dias/)).toBeInTheDocument();
    expect(within(cartao("Última visita")).getByText(/2 visitas/)).toBeInTheDocument();
    expect(within(cartao("Veículos")).getByText("1")).toBeInTheDocument();
    expect(screen.queryByText(/não tem acesso/)).not.toBeInTheDocument();
  });

  it("conta zerada pela correção aparece como abatida, sem 'recebida em' nem R$ 0,00 (#1195)", async () => {
    buscarFichaDoCliente.mockResolvedValue(
      ficha({
        contas: [
          {
            id: "z",
            loja_id: "loja-a",
            ordem_servico_id: "os4",
            descricao: "Diferença da correção da OS 4 (abatida na correção)",
            valor: 0,
            vencimento: diaDeCalendario(-2),
            status: "recebido",
            data_recebimento: new Date().toISOString(),
            origem: "correcao",
            caixa_movimento_id: null,
          },
        ],
      }),
    );
    montar();

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    const linha = screen.getByText(/Diferença da correção da OS 4/).closest("li") as HTMLElement;
    expect(within(linha).getByText(/Abatida na correção da OS 4/)).toBeInTheDocument();
    expect(within(linha).queryByText(/recebida/)).toBeNull();
    expect(within(linha).queryByText(/R[$].0,00/)).toBeNull();
  });

  it("'O que comprou' tem a coluna 'Forma', e a lista repetida de 'Como pagou' não existe mais", async () => {
    buscarFichaDoCliente.mockResolvedValue(ficha());
    montar();

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    const comprou = secao(/O que comprou/);
    const os4Linha = within(comprou).getByRole("button", { name: /OS 4/ }).closest("li") as HTMLElement;
    expect(within(os4Linha).getByText("Forma")).toBeInTheDocument();
    expect(within(os4Linha).getByText("Cartão de crédito · 3x")).toBeInTheDocument();
    const os3Linha = within(comprou).getByRole("button", { name: /OS 3/ }).closest("li") as HTMLElement;
    expect(within(os3Linha).getByText("Pix · à vista")).toBeInTheDocument();
    // A forma aparece uma vez só na tela: "Como pagou" virou a coluna.
    expect(screen.queryByRole("heading", { name: "Como pagou" })).not.toBeInTheDocument();
    expect(screen.getAllByText(/Cartão de crédito/)).toHaveLength(1);
  });

  it("o perfil mostra as 6 compras mais recentes, e o 'Ver todos' mostra o resto", async () => {
    buscarFichaDoCliente.mockResolvedValue(ficha({ ordens: muitasOrdens(9), contas: [] }));
    montar();

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    const comprou = secao(/O que comprou/);
    expect(linhas(comprou)).toHaveLength(6);
    expect(within(comprou).getByRole("button", { name: /OS 101/ })).toBeInTheDocument();
    expect(within(comprou).queryByRole("button", { name: /OS 107/ })).not.toBeInTheDocument();

    await userEvent.setup().click(within(comprou).getByRole("button", { name: "Ver todos (9)" }));
    expect(linhas(comprou)).toHaveLength(9);
    expect(within(comprou).getByRole("button", { name: /OS 109/ })).toBeInTheDocument();
  });

  it("a placa da compra é o atalho pra ficha do veículo", async () => {
    buscarFichaDoCliente.mockResolvedValue(ficha({ ordens: [{ ...os3, veiculo_id: "v1" }], contas: [] }));
    montar();

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    const comprou = secao(/O que comprou/);
    await userEvent.setup().click(within(comprou).getByRole("button", { name: "ABC1D23" }));
    expect(screen.getByText("Fui pra /veiculos/v1, abrir:")).toBeInTheDocument();
  });

  it("sem Contas a Receber: NÃO pede as contas, e o que deve mostra '—' com a frase, nunca R$ 0,00", async () => {
    operador = { id: "op", admin: false, permissoes: ["clientes", "ordens_servico"] };
    buscarFichaDoCliente.mockResolvedValue(ficha({ contas: null }));
    montar();

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    expect(buscarFichaDoCliente).toHaveBeenCalledWith("c1", {
      clientes: true,
      ordens: true,
      contasReceber: false,
    });
    expect(within(secao("O que deve")).getByText("Você não tem acesso a Contas a Receber.")).toBeInTheDocument();
    const deve = cartao("Deve");
    expect(within(deve).queryByText(/R\$/)).not.toBeInTheDocument();
    expect(within(deve).getByText("—")).toBeInTheDocument();
    expect(screen.queryByText("Não deve nada")).not.toBeInTheDocument();
    // as compras continuam aparecendo
    expect(within(secao(/O que comprou/)).getByRole("button", { name: /OS 4/ })).toBeInTheDocument();
  });

  it("sem Ordens de Serviço: a forma é '—' (nunca um palpite), e a OS não vira atalho", async () => {
    operador = { id: "op", admin: false, permissoes: ["clientes"] };
    // a janela de OS não traz forma de pagamento
    const semForma = [os3, os4].map((o) => ({ ...o, forma_pagamento: undefined, parcelas: undefined }));
    buscarFichaDoCliente.mockResolvedValue(ficha({ ordens: semForma, contas: null }));
    montar();

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    const comprou = secao(/O que comprou/);
    expect(within(comprou).queryByText(/Pix/)).not.toBeInTheDocument();
    expect(within(comprou).getAllByText("sem acesso às OS")).toHaveLength(2);
    expect(within(comprou).queryByText(/à vista/)).not.toBeInTheDocument();
    expect(within(comprou).queryByRole("button", { name: /OS 4/ })).not.toBeInTheDocument();
    expect(within(comprou).getByText("OS 4")).toBeInTheDocument();
  });

  it("OS faturada sem a forma gravada: '—', nunca 'à vista' de palpite", async () => {
    buscarFichaDoCliente.mockResolvedValue(
      ficha({ ordens: [{ ...os3, forma_pagamento: null, parcelas: 1 }], contas: [] }),
    );
    montar();

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    expect(within(secao(/O que comprou/)).queryByText(/à vista/)).not.toBeInTheDocument();
  });

  it("clicar na OS leva pra lista de OS pedindo pra abrir aquela ordem", async () => {
    buscarFichaDoCliente.mockResolvedValue(ficha());
    montar();

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    await userEvent.setup().click(within(secao(/O que comprou/)).getByRole("button", { name: /OS 4/ }));
    expect(screen.getByText("Fui pra /ordens-servico, abrir: os4, voltar pra ficha")).toBeInTheDocument();
  });

  it("OS de outra loja: aparece com o nome da loja, sem um atalho que não abriria", async () => {
    buscarFichaDoCliente.mockResolvedValue(ficha({ ordens: [{ ...os3, loja_id: "loja-b" }, os4] }));
    montar();

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    const comprou = secao(/O que comprou/);
    expect(within(comprou).getByRole("button", { name: /OS 4/ })).toBeInTheDocument();
    expect(within(comprou).queryByRole("button", { name: /OS 3/ })).not.toBeInTheDocument();
    const os3Linha = within(comprou).getByText("OS 3").closest("li") as HTMLElement;
    expect(within(os3Linha).getByText(/Loja Vila/)).toBeInTheDocument();
    // no lugar do atalho, o porquê
    expect(within(os3Linha).getByText("outra loja")).toBeInTheDocument();
  });

  it("'Editar cliente' leva pra edição dele em Clientes", async () => {
    buscarFichaDoCliente.mockResolvedValue(ficha());
    montar();

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    await userEvent.setup().click(screen.getByRole("button", { name: "Editar cliente" }));
    expect(screen.getByText("Em Clientes, editar: c1")).toBeInTheDocument();
  });

  it("clicar na palavra 'Voltar', e não só na seta, volta pra tela de antes", async () => {
    buscarFichaDoCliente.mockResolvedValue(ficha());
    render(
      <MemoryRouter initialEntries={["/de-onde-veio", "/clientes/c1"]} initialIndex={1}>
        <Routes>
          <Route path="/clientes/:id" element={<FichaClientePage />} />
          <Route path="/de-onde-veio" element={<p>Tela de antes</p>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    await userEvent.setup().click(screen.getByText("Voltar"));
    expect(await screen.findByText("Tela de antes")).toBeInTheDocument();
  });

  it("na ficha do Consumidor final não há 'Editar cliente' (ele não se edita pela lista)", async () => {
    buscarFichaDoCliente.mockResolvedValue(
      ficha({ cliente: { id: CLIENTE_CONSUMIDOR_ID, nome: "Consumidor final", telefone: null } }),
    );
    montar();

    await screen.findByRole("heading", { name: "Consumidor final" });
    expect(screen.queryByRole("button", { name: "Editar cliente" })).not.toBeInTheDocument();
  });

  it("sem o módulo Clientes, não há 'Editar cliente'", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico"] };
    buscarFichaDoCliente.mockResolvedValue(ficha({ contas: null }));
    montar();

    await screen.findByRole("heading", { name: "Carlos Eduardo Lima" });
    expect(screen.queryByRole("button", { name: "Editar cliente" })).not.toBeInTheDocument();
  });

  it("erro ao carregar: diz o que houve e 'Tentar de novo' busca de novo", async () => {
    buscarFichaDoCliente.mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue(ficha());
    montar();

    await userEvent.setup().click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByRole("heading", { name: "Carlos Eduardo Lima" })).toBeInTheDocument();
    expect(buscarFichaDoCliente).toHaveBeenCalledTimes(2);
  });

  it("cliente que não existe: diz isso, sem quebrar", async () => {
    buscarFichaDoCliente.mockResolvedValue(null);
    montar();
    expect(await screen.findByText(/Cliente não encontrado/)).toBeInTheDocument();
  });
});

describe("LinkCliente", () => {
  it("o nome abre a ficha sem disparar o clique da linha; o Consumidor não vira atalho", async () => {
    (window as unknown as { cliqueNaLinha: boolean }).cliqueNaLinha = false;
    buscarFichaDoCliente.mockResolvedValue(ficha());
    montar("/lista");

    expect(screen.queryByRole("button", { name: "Consumidor" })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Carlos Eduardo Lima" }));
    expect(await screen.findByRole("heading", { name: "Carlos Eduardo Lima" })).toBeInTheDocument();
    expect((window as unknown as { cliqueNaLinha: boolean }).cliqueNaLinha).toBe(false);
  });

  it("sem poder abrir a ficha, o nome é só texto, sem atalho", () => {
    podeAbrirNaLista = false;
    montar("/lista");
    expect(screen.getByText("Carlos Eduardo Lima")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Carlos Eduardo Lima" })).not.toBeInTheDocument();
  });
});
