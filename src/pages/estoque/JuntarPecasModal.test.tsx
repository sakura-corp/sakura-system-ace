// @vitest-environment jsdom
/**
 * Teste de TELA do "Juntar peças repetidas" (#656).
 *
 * As contas (prévia, campos diferentes) já são testadas em
 * `schemas/juntarPecas.test.ts`. Aqui se guarda a LIGAÇÃO: que a tela lista
 * os pares, mostra a frase, manda pro banco só os campos que a pessoa
 * escolheu, e não deixa juntar quando o banco diz que falta acesso.
 *
 * Desde a #721 a janela não busca o catálogo sozinha: usa a lista que a tela
 * de Estoque já tem, e depois de juntar pede pra ela recarregar UMA vez. O
 * `TelaDeEstoque` abaixo faz o papel da tela: `catalogo` é o que ela carrega.
 */
import { useCallback, useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor, within } from "@/testes/tela";
import type { Peca } from "@/types/peca";
import type { ResumoPecaJuntar } from "@/schemas/juntarPecas";

vi.mock("@/lib/pecas", () => ({
  listarPecas: vi.fn(),
  resumoPecaParaJuntar: vi.fn(),
  juntarPecas: vi.fn(),
  buscarPecasPorIds: vi.fn(),
}));

import { buscarPecasPorIds, juntarPecas, listarPecas, resumoPecaParaJuntar } from "@/lib/pecas";
import { pecaVista } from "@/schemas/juntarPecas";
import { JuntarPecasModal } from "./JuntarPecasModal";

function peca(extra: Partial<Peca>): Peca {
  return {
    id: "x",
    descricao: "Pneu 175/70 R13 Pirelli",
    codigo_barras: null,
    codigo_interno: null,
    marca: null,
    modelo: null,
    unidade: "UN",
    categoria_id: null,
    estoque_minimo: 0,
    prazo_garantia_dias: null,
    aplicacao: null,
    preco_custo: null,
    preco_venda: null,
    ncm: null,
    cest: null,
    cfop_padrao: null,
    origem: null,
    cst_ou_csosn: null,
    aliquota_icms: null,
    medida: null,
    indice_carga_velocidade: null,
    dot: null,
    ativo: true,
    criado_em: "2026-01-01T00:00:00.000Z",
    ...extra,
  } as Peca;
}

const velha = peca({ id: "a", codigo_barras: "789", preco_venda: 100, criado_em: "2026-01-01T00:00:00.000Z" });
const nova = peca({ id: "b", codigo_barras: "789", preco_venda: 120, criado_em: "2026-02-01T00:00:00.000Z", ativo: false });

function resumo(extra: Partial<ResumoPecaJuntar>): ResumoPecaJuntar {
  return {
    lojas_sem_acesso: 0, movimentos: 0, itens_os: 0, os: 0, contagens: 0,
    itens_compra: 0, compras: 0, cotacoes: 0,
    estoque: [{ loja_id: "l1", loja_nome: "Matriz", saldo: 4 }],
    ...extra,
  };
}

/** O catálogo como a tela de Estoque carrega. */
const catalogo = vi.fn<() => Promise<Peca[]>>();

beforeEach(() => {
  vi.clearAllMocks();
  catalogo.mockResolvedValue([velha, nova]);
  vi.mocked(resumoPecaParaJuntar).mockImplementation(async (id) =>
    id === "a" ? resumo({}) : resumo({ os: 12, compras: 3, contagens: 1, estoque: [{ loja_id: "l1", loja_nome: "Matriz", saldo: 2 }] }),
  );
  vi.mocked(juntarPecas).mockResolvedValue(undefined);
  vi.mocked(buscarPecasPorIds).mockResolvedValue([velha, nova]);
});

/** O papel da tela de Estoque: carrega o catálogo e o recarrega quando pedem. */
function TelaDeEstoque({ onRecarregou }: { onRecarregou: () => void }) {
  const [pecas, setPecas] = useState<Peca[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      setPecas(await catalogo());
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setCarregando(false);
    }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);
  return (
    <JuntarPecasModal
      categorias={[]}
      pecas={pecas}
      carregando={carregando}
      erroAoCarregar={erro}
      onFechar={vi.fn()}
      onRecarregar={async () => {
        onRecarregou();
        await carregar();
      }}
    />
  );
}

function montar() {
  const onJuntado = vi.fn();
  const r = renderizar(<TelaDeEstoque onRecarregou={onJuntado} />);
  return { ...r, onJuntado };
}

async function abrirPar(user: ReturnType<typeof montar>["user"]) {
  await user.click(await screen.findByRole("button", { name: /Conferir/ }));
  await screen.findByText(/Estoque 4 \+ 2 = 6/);
}

describe("JuntarPecasModal", () => {
  it("lista o par suspeito com o motivo e a peça inativa marcada", async () => {
    montar();
    expect(screen.getByText("Procurando peças repetidas…")).toBeInTheDocument();
    expect(await screen.findByText("Motivo: mesmo código de barras")).toBeInTheDocument();
    expect(screen.getByText("Pneu 175/70 R13 Pirelli (inativa)")).toBeInTheDocument();
  });

  it("se a busca falha, não diz que está tudo certo e deixa tentar de novo", async () => {
    catalogo.mockRejectedValueOnce(new Error("sem internet"));
    const { user } = montar();
    expect(await screen.findByRole("alert")).toHaveTextContent(/sem internet/);
    expect(screen.queryByText(/Está tudo certo/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Motivo: mesmo código de barras")).toBeInTheDocument();
  });

  it("sem pares, diz que não achou", async () => {
    catalogo.mockResolvedValue([velha]);
    montar();
    expect(await screen.findByText(/Não achei peças repetidas/)).toBeInTheDocument();
  });

  it("mostra a frase da prévia e manda só o campo escolhido ao juntar", async () => {
    const { user, onJuntado } = montar();
    await abrirPar(user);
    expect(screen.getByText(/12 OS, 3 compras e 1 contagem passam pra/)).toBeInTheDocument();

    // A que fica é a mais antiga ("a"). Pega o preço de venda da que sai.
    const grupo = screen.getByRole("group", { name: "Preço venda" });
    // Preço em reais, como no resto do programa (e não "120").
    expect(grupo).toHaveTextContent(/R\$\s?100,00/);
    expect(grupo).toHaveTextContent(/R\$\s?120,00/);
    await user.click(grupo.querySelectorAll<HTMLInputElement>("input")[1]);

    await user.click(screen.getByRole("button", { name: "Juntar estas duas" }));
    await user.click(screen.getByRole("button", { name: "Sim, juntar" }));

    // Junto vai o que a pessoa VIU na prévia: se o banco mudou desde então,
    // ele recusa em vez de juntar com números diferentes dos mostrados.
    await waitFor(() =>
      expect(juntarPecas).toHaveBeenCalledWith("a", "b", ["preco_venda"], {
        fica: { ...resumo({}), peca: pecaVista(velha) },
        sai: {
          ...resumo({ os: 12, compras: 3, contagens: 1, estoque: [{ loja_id: "l1", loja_nome: "Matriz", saldo: 2 }] }),
          // e os campos como a pessoa viu: o banco recusa se o preço mudou desde então
          peca: expect.objectContaining({ preco_venda: 120, descricao: "Pneu 175/70 R13 Pirelli" }),
        },
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(/Pronto/);
    await waitFor(() => expect(onJuntado).toHaveBeenCalled());
  });

  // #721: a janela usava a própria busca (além da lista da tela) e, depois de
  // juntar, o catálogo era carregado duas vezes.
  it("usa a lista da tela de Estoque e, depois de juntar, recarrega uma vez só", async () => {
    const { user, onJuntado } = montar();
    await abrirPar(user);
    expect(catalogo).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Juntar estas duas" }));
    await user.click(screen.getByRole("button", { name: "Sim, juntar" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/Pronto/);
    await waitFor(() => expect(onJuntado).toHaveBeenCalledTimes(1));
    expect(catalogo).toHaveBeenCalledTimes(2);
    expect(listarPecas).not.toHaveBeenCalled();
  });

  it("prévia velha recusada: busca a prévia de novo, mostra os números novos e junta com eles", async () => {
    vi.mocked(juntarPecas).mockRejectedValueOnce(
      new Error("Os números das peças mudaram desde a prévia (alguém mexeu nelas agora há pouco). Confira a prévia de novo antes de juntar."),
    );
    const { user } = montar();
    await abrirPar(user);

    // enquanto a tela estava aberta, outro computador lançou estoque da "b" e mudou o preço dela
    const novaDepois = { ...nova, preco_venda: 130 };
    vi.mocked(buscarPecasPorIds).mockResolvedValue([velha, novaDepois]);
    vi.mocked(resumoPecaParaJuntar).mockImplementation(async (id) =>
      id === "a" ? resumo({}) : resumo({ os: 12, compras: 3, contagens: 1, estoque: [{ loja_id: "l1", loja_nome: "Matriz", saldo: 5 }] }),
    );

    await user.click(screen.getByRole("button", { name: "Juntar estas duas" }));
    await user.click(screen.getByRole("button", { name: "Sim, juntar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/mudaram desde a prévia/);
    expect(screen.getByRole("alert")).toHaveTextContent(/números de agora/);
    // a prévia mostrada é a nova, e o preço também
    expect(await screen.findByText(/Estoque 4 \+ 5 = 9/)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Preço venda" })).toHaveTextContent(/R\$\s?130,00/);

    vi.mocked(juntarPecas).mockClear();
    await user.click(screen.getByRole("button", { name: "Juntar estas duas" }));
    await user.click(screen.getByRole("button", { name: "Sim, juntar" }));
    await waitFor(() =>
      expect(juntarPecas).toHaveBeenCalledWith("a", "b", expect.any(Array), {
        fica: expect.objectContaining({ os: 0 }),
        sai: expect.objectContaining({ estoque: [{ loja_id: "l1", loja_nome: "Matriz", saldo: 5 }], peca: expect.objectContaining({ preco_venda: 130 }) }),
      }),
    );
  });

  it("prévia velha e a peça sumiu (outro computador já juntou): volta pra lista e procura de novo", async () => {
    vi.mocked(juntarPecas).mockRejectedValueOnce(new Error("Os dados das peças mudaram desde a prévia (alguém mexeu nelas agora há pouco)."));
    const { user } = montar();
    await abrirPar(user);
    vi.mocked(buscarPecasPorIds).mockResolvedValue([velha]);
    catalogo.mockResolvedValue([velha]);
    await user.click(screen.getByRole("button", { name: "Juntar estas duas" }));
    await user.click(screen.getByRole("button", { name: "Sim, juntar" }));
    expect(await screen.findByText(/Não achei peças repetidas/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/não existe mais/);
  });

  it("outro erro ao juntar: não busca a prévia de novo", async () => {
    vi.mocked(juntarPecas).mockRejectedValueOnce(new Error("sem internet"));
    const { user } = montar();
    await abrirPar(user);
    vi.mocked(resumoPecaParaJuntar).mockClear();
    await user.click(screen.getByRole("button", { name: "Juntar estas duas" }));
    await user.click(screen.getByRole("button", { name: "Sim, juntar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/sem internet/);
    expect(resumoPecaParaJuntar).not.toHaveBeenCalled();
    expect(buscarPecasPorIds).not.toHaveBeenCalled();
  });

  it("não junta sem a confirmação final", async () => {
    const { user } = montar();
    await abrirPar(user);
    await user.click(screen.getByRole("button", { name: "Juntar estas duas" }));
    await user.click(screen.getByRole("button", { name: "Não, voltar" }));
    expect(juntarPecas).not.toHaveBeenCalled();
  });

  it("trocar quem fica inverte os lados", async () => {
    const { user } = montar();
    await abrirPar(user);
    await user.click(screen.getByRole("button", { name: /Trocar/ }));
    await screen.findByRole("button", { name: "Juntar estas duas" });
    await user.click(screen.getByRole("button", { name: "Juntar estas duas" }));
    await user.click(screen.getByRole("button", { name: "Sim, juntar" }));
    await waitFor(() =>
      expect(juntarPecas).toHaveBeenCalledWith("b", "a", expect.any(Array), {
        // trocou quem fica: os resumos trocam junto
        fica: expect.objectContaining({ os: 12 }),
        sai: expect.objectContaining({ os: 0 }),
      }),
    );
  });

  // #721: o lucro e a comissão das OS antigas usam o custo atual da peça.
  it("custo diferente: a prévia avisa que o lucro das OS antigas muda; custo igual, não", async () => {
    catalogo.mockResolvedValue([{ ...velha, preco_custo: 100 }, { ...nova, preco_custo: 80 }]);
    const { user } = montar();
    await abrirPar(user);
    expect(screen.getByText(/preço de custo diferente/)).toHaveTextContent(/passam a usar R\$\s?100,00/);

    // Escolher o custo da que sai muda o aviso junto.
    const grupo = screen.getByRole("group", { name: "Preço custo" });
    await user.click(grupo.querySelectorAll<HTMLInputElement>("input")[1]);
    expect(screen.getByText(/preço de custo diferente/)).toHaveTextContent(/passam a usar R\$\s?80,00/);
  });

  it("custo igual: sem aviso de custo", async () => {
    const { user } = montar();
    await abrirPar(user);
    expect(screen.queryByText(/preço de custo diferente/)).not.toBeInTheDocument();
  });

  it("sem acesso a todas as lojas, mostra a frase e não oferece juntar", async () => {
    vi.mocked(resumoPecaParaJuntar).mockResolvedValue(resumo({ lojas_sem_acesso: 1 }));
    const { user } = montar();
    await user.click(await screen.findByRole("button", { name: /Conferir/ }));
    expect(await screen.findByText(/loja que você não administra/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Juntar estas duas" })).not.toBeInTheDocument();
  });

  // #1240: o "Sim, juntar" ficava no fim do corpo da janela, fora da vista.
  it("ao confirmar, 'Sim, juntar' e 'Não, voltar' ficam no rodapé, no lugar do 'Fechar'", async () => {
    const { user } = montar();
    await abrirPar(user);
    const rodape = () => document.querySelector<HTMLElement>("[data-modal-rodape]")!;
    expect(rodape()).toHaveTextContent("Fechar");
    // o primeiro passo também fica à vista, sem rolar
    expect(rodape()).toContainElement(screen.getByRole("button", { name: "Juntar estas duas" }));

    await user.click(screen.getByRole("button", { name: "Juntar estas duas" }));
    const sim = screen.getByRole("button", { name: "Sim, juntar" });
    const nao = screen.getByRole("button", { name: "Não, voltar" });
    expect(rodape()).toContainElement(sim);
    expect(rodape()).toContainElement(nao);
    // Enter duas vezes não pode juntar: o foco vai pro "Não, voltar", nunca pro "Sim"
    expect(nao).toHaveFocus();
    // o leitor de tela lê a pergunta junto com os botões
    expect(nao).toHaveAccessibleDescription(/será apagada e não dá para desfazer/);
    expect(sim).toHaveAccessibleDescription(/será apagada e não dá para desfazer/);
    expect(within(rodape()).queryByRole("button", { name: "Fechar" })).not.toBeInTheDocument();
    // a pergunta vai junto, à vista: o que será apagado
    expect(rodape()).toHaveTextContent(/será apagada e não dá para desfazer/);

    await user.click(nao);
    expect(rodape()).toHaveTextContent("Fechar");
    expect(screen.getByRole("button", { name: "Juntar estas duas" })).toBeInTheDocument();
  });

  // #1240: o mesmo código num LE e num LD continua na lista, mas avisa.
  it("mesmo código em lados opostos: o par aparece com o aviso, na lista e na conferência", async () => {
    catalogo.mockResolvedValue([
      { ...velha, descricao: "Amortecedor dianteiro LE" },
      { ...nova, descricao: "Amortecedor dianteiro LD" },
    ]);
    const { user } = montar();
    expect(await screen.findByText(/Mesmo código, mas uma é lado esquerdo/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Conferir/ }));
    await screen.findByText(/Estoque 4 \+ 2 = 6/);
    expect(screen.getByText(/Mesmo código, mas uma é lado esquerdo/)).toBeInTheDocument();
  });

  it("par sem lados opostos: sem o aviso de lado", async () => {
    montar();
    await screen.findByText("Motivo: mesmo código de barras");
    expect(screen.queryByText(/lado esquerdo/)).not.toBeInTheDocument();
  });
});
