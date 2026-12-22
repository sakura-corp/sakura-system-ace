// @vitest-environment jsdom
/**
 * #388: o "Classificar" do DRE leva a `/configuracoes?secao=categorias-caixa`; a
 * seção "Categorias de caixa" já tem de chegar aberta (e as outras, fechadas).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { render, waitFor } from "@testing-library/react";
import { renderizar, screen } from "@/testes/tela";

const loja = { id: "loja-a", nome: "Loja Teste", cidade: "Cidade Teste" };
const operador = { id: "op-1", nome: "Admin Teste", usuario: "admin", admin: true, ativo: true, permissoes: [] };

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual: loja }),
}));

const m = vi.hoisted(() => ({
  buscarConfiguracaoFiscal: vi.fn(),
  buscarTextoGarantia: vi.fn(),
  salvarConfiguracaoFiscal: vi.fn(),
  salvarTextoGarantia: vi.fn(),
  listarTaxasMaquininha: vi.fn(),
  salvarTaxasMaquininha: vi.fn(),
}));

vi.mock("@/lib/configuracoes", async (original) => ({
  ...(await original<object>()),
  listarJurosParcelas: vi.fn().mockResolvedValue([]),
  buscarConfiguracaoPainelInicio: vi.fn().mockResolvedValue([]),
  buscarConfiguracaoPix: vi.fn().mockResolvedValue(null),
  buscarLinkAvaliacao: vi.fn().mockResolvedValue(null),
  buscarConfiguracaoFiscal: m.buscarConfiguracaoFiscal,
  buscarTextoGarantia: m.buscarTextoGarantia,
  salvarConfiguracaoFiscal: m.salvarConfiguracaoFiscal,
  salvarTextoGarantia: m.salvarTextoGarantia,
}));
vi.mock("@/lib/taxasMaquininha", async (original) => ({
  ...(await original<object>()),
  listarTaxasMaquininha: m.listarTaxasMaquininha,
  salvarTaxasMaquininha: m.salvarTaxasMaquininha,
}));
vi.mock("@/lib/operadores", async (original) => ({
  ...(await original<object>()),
  listarOperadores: vi.fn().mockResolvedValue([operador]),
}));
vi.mock("@/lib/lojas", async (original) => ({
  ...(await original<object>()),
  listarLojas: vi.fn().mockResolvedValue([loja]),
  listarLojasDoOperador: vi.fn().mockResolvedValue([loja]),
}));
vi.mock("@/lib/depositos", async (original) => ({
  ...(await original<object>()),
  listarDepositos: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/categorias", async (original) => ({
  ...(await original<object>()),
  listarCategorias: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/categoriasCaixa", async (original) => ({
  ...(await original<object>()),
  listarCategoriasCaixa: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/categoriasServico", async (original) => ({
  ...(await original<object>()),
  listarCategoriasServico: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/modelosWhatsapp", async (original) => ({
  ...(await original<object>()),
  listarModelosWhatsapp: vi.fn().mockResolvedValue({}),
}));
vi.mock("@/lib/computadores", async (original) => ({
  ...(await original<object>()),
  listarComputadores: vi.fn().mockResolvedValue([]),
}));

const { ConfiguracoesPage } = await import("./ConfiguracoesPage");

function naRota(endereco: string) {
  return render(
    <MemoryRouter initialEntries={[endereco]}>
      <ConfiguracoesPage />
    </MemoryRouter>,
  );
}

const TITULO = "Categorias de caixa (Entradas e Saídas)";

beforeEach(() => {
  vi.clearAllMocks();
  m.buscarConfiguracaoFiscal.mockResolvedValue(null);
  m.buscarTextoGarantia.mockResolvedValue("");
  m.listarTaxasMaquininha.mockResolvedValue([]);
});

describe("Configurações: ?secao=categorias-caixa", () => {
  it("abre a seção das categorias de caixa e deixa as outras fechadas", async () => {
    naRota("/configuracoes?secao=categorias-caixa");
    const botao = await screen.findByRole("button", { name: new RegExp(TITULO.replace(/[()]/g, "\\$&")) });
    expect(botao).toHaveAttribute("aria-expanded", "true");
    const outra = screen.getByRole("button", { name: /^Texto de garantia/ });
    expect(outra).toHaveAttribute("aria-expanded", "false");
  });

  it("sem o parâmetro, a seção continua fechada", async () => {
    naRota("/configuracoes");
    const botao = await screen.findByRole("button", { name: new RegExp(TITULO.replace(/[()]/g, "\\$&")) });
    expect(botao).toHaveAttribute("aria-expanded", "false");
  });

  // #1100 (#1079, item 2): abrir uma seção fecha a que estava aberta, senão
  // aparecem dois "Salvar" laranja na tela e não se sabe qual grava o quê.
  it("abrir uma seção fecha a que estava aberta", async () => {
    const { user } = renderizar(<ConfiguracoesPage />);
    const lojas = await screen.findByRole("button", { name: /^Lojas/ });
    const pix = screen.getByRole("button", { name: /^Pix \(cobrança e faturamento\)/ });
    await user.click(lojas);
    expect(lojas).toHaveAttribute("aria-expanded", "true");
    await user.click(pix);
    expect(pix).toHaveAttribute("aria-expanded", "true");
    expect(lojas).toHaveAttribute("aria-expanded", "false");
    // E clicar de novo na aberta fecha ela (fica nenhuma aberta).
    await user.click(pix);
    expect(pix).toHaveAttribute("aria-expanded", "false");
  });

  // A revisão da #1100: com a sanfona, abrir outra seção fecha esta sozinha.
  // O que foi digitado e ainda não salvo não pode sumir com isso.
  it("abrir outra seção e voltar não perde o que foi digitado sem salvar", async () => {
    const { user } = renderizar(<ConfiguracoesPage />);
    const garantia = await screen.findByRole("button", { name: /^Texto de garantia/ });
    await user.click(garantia);
    const caixa = await screen.findByRole("textbox");
    await user.type(caixa, "Rascunho da garantia");
    await user.click(screen.getByRole("button", { name: /^Juros de parcelamento/ }));
    expect(garantia).toHaveAttribute("aria-expanded", "false");
    expect(caixa).not.toBeVisible();
    await user.click(garantia);
    expect(screen.getByDisplayValue("Rascunho da garantia")).toBeVisible();
  });

  it("ao entrar, só a seção dos operadores está aberta", async () => {
    naRota("/configuracoes");
    const operadores = await screen.findByRole("button", { name: /^Operadores/ });
    expect(operadores).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("button", { expanded: true })).toHaveLength(1);
  });

  // A rolagem acontece num efeito que só dispara depois que os dados da loja
  // carregam (`secoesDaLoja`); o botão da seção já aparece antes disso. Esperar o
  // botão e conferir na hora corria contra o efeito (falhava de vez em quando).
  it("rola até a seção quando o navegador sabe rolar", async () => {
    const rolar = vi.fn();
    Element.prototype.scrollIntoView = rolar;
    try {
      naRota("/configuracoes?secao=categorias-caixa");
      await screen.findByRole("button", { name: new RegExp(TITULO.replace(/[()]/g, "\\$&")) });
      await waitFor(() => expect(rolar).toHaveBeenCalled());
    } finally {
      // @ts-expect-error limpeza do que o teste pôs no jsdom
      delete Element.prototype.scrollIntoView;
    }
  });

  // A causa da corrida, de forma determinística: o botão da seção entra no DOM num
  // commit e a rolagem só roda no efeito DEPOIS dele. Um observador de mutações
  // roda logo depois do commit, antes do efeito: ali a rolagem ainda não rodou.
  // Quem espera o botão e confere "rolou" na hora perde a corrida sempre que o
  // `findByRole` resolve nesse intervalo (num CI lento, de vez em quando); quem
  // espera a chamada (`waitFor`) passa sempre.
  it("a rolagem roda depois de o botão aparecer, então o teste tem que esperar por ela", async () => {
    const rolar = vi.fn();
    Element.prototype.scrollIntoView = rolar;
    let chamadasQuandoOBotaoApareceu: number | null = null;
    const observador = new MutationObserver(() => {
      if (chamadasQuandoOBotaoApareceu === null && screen.queryByRole("button", { name: /^Categorias de caixa/ })) {
        chamadasQuandoOBotaoApareceu = rolar.mock.calls.length;
      }
    });
    observador.observe(document.body, { childList: true, subtree: true });
    try {
      naRota("/configuracoes?secao=categorias-caixa");
      await waitFor(() => expect(rolar).toHaveBeenCalled());
      expect(chamadasQuandoOBotaoApareceu).toBe(0); // quando o botão apareceu, a rolagem ainda não tinha rodado
    } finally {
      observador.disconnect();
      // @ts-expect-error limpeza do que o teste pôs no jsdom
      delete Element.prototype.scrollIntoView;
    }
  });
});
