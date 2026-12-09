// @vitest-environment jsdom
/**
 * #1100 (#1079, item 3): as mensagens de WhatsApp tinham um "Salvar" por
 * bloco (o link, o contato e cada um dos modelos). Agora é um só, no fim da
 * seção, e ele grava só o que mudou: um modelo que ninguém mexeu não vira
 * texto da loja (senão ele deixaria de acompanhar o texto padrão).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor } from "@/testes/tela";
import { MODELOS_WHATSAPP } from "@/schemas/whatsapp";

const salvarModeloWhatsapp = vi.fn();
const salvarLinkAvaliacao = vi.fn();
const salvarContatoContabilidade = vi.fn();
vi.mock("@/lib/configuracoes", () => ({
  salvarLinkAvaliacao: (...a: unknown[]) => salvarLinkAvaliacao(...a),
}));
vi.mock("@/lib/contabilidade", () => ({
  buscarContatoContabilidade: vi.fn().mockResolvedValue(null),
  salvarContatoContabilidade: (...a: unknown[]) => salvarContatoContabilidade(...a),
}));
vi.mock("@/lib/modelosWhatsapp", async () => {
  const { modeloPorChave } = await import("@/schemas/whatsapp");
  return {
    salvarModeloWhatsapp: (...a: unknown[]) => salvarModeloWhatsapp(...a),
    textoDoModelo: (m: Record<string, string>, c: never) => m[c] ?? modeloPorChave(c).padrao,
  };
});

const { ModelosWhatsappSection } = await import("./ModelosWhatsappSection");

const [primeiro, segundo] = MODELOS_WHATSAPP;

function montar() {
  const onSalvo = vi.fn().mockResolvedValue(undefined);
  const r = renderizar(
    <ModelosWhatsappSection modelos={{}} lojaId="loja-a" linkAvaliacao="" onSalvo={onSalvo} />,
  );
  return { ...r, onSalvo };
}

beforeEach(() => {
  salvarModeloWhatsapp.mockReset().mockResolvedValue(undefined);
  salvarLinkAvaliacao.mockReset().mockResolvedValue(undefined);
  salvarContatoContabilidade.mockReset().mockResolvedValue(undefined);
});

describe("Mensagens de WhatsApp: um Salvar só", () => {
  it("a seção tem um botão de salvar só", async () => {
    montar();
    await screen.findByLabelText("Nome da contabilidade");
    expect(screen.getAllByRole("button", { name: /^Salvar/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Salvar mensagens" })).toBeInTheDocument();
  });

  it("um clique grava as duas mensagens mudadas, e só elas", async () => {
    const { user, onSalvo } = montar();
    const caixa1 = screen.getByRole("textbox", { name: primeiro.titulo });
    const caixa2 = screen.getByRole("textbox", { name: segundo.titulo });
    await user.clear(caixa1);
    await user.type(caixa1, "Texto um");
    await user.clear(caixa2);
    await user.type(caixa2, "Texto dois");
    await user.click(screen.getByRole("button", { name: "Salvar mensagens" }));

    await waitFor(() => expect(salvarModeloWhatsapp).toHaveBeenCalledTimes(2));
    expect(salvarModeloWhatsapp).toHaveBeenCalledWith("loja-a", primeiro.chave, "Texto um");
    expect(salvarModeloWhatsapp).toHaveBeenCalledWith("loja-a", segundo.chave, "Texto dois");
    expect(salvarLinkAvaliacao).not.toHaveBeenCalled();
    expect(salvarContatoContabilidade).not.toHaveBeenCalled();
    expect(await screen.findByText("Mensagens salvas.")).toBeInTheDocument();
    expect(onSalvo).toHaveBeenCalledTimes(1);
  });

  it("o mesmo Salvar grava o link e o contato junto com as mensagens", async () => {
    const { user } = montar();
    await user.type(
      screen.getByLabelText("Link de avaliação no Google"),
      "https://g.page/r/x/review",
    );
    await user.type(await screen.findByLabelText("Nome da contabilidade"), "Marta");
    await user.type(screen.getByLabelText("E-mail da contabilidade"), "marta@exemplo.com");
    const caixa = screen.getByRole("textbox", { name: primeiro.titulo });
    await user.type(caixa, "!");
    await user.click(screen.getByRole("button", { name: "Salvar mensagens" }));

    await waitFor(() =>
      expect(salvarLinkAvaliacao).toHaveBeenCalledWith("loja-a", "https://g.page/r/x/review"),
    );
    expect(salvarContatoContabilidade).toHaveBeenCalledWith("loja-a", {
      nome: "Marta",
      whatsapp: "",
      email: "marta@exemplo.com",
    });
    expect(salvarModeloWhatsapp).toHaveBeenCalledTimes(1);
    expect(salvarModeloWhatsapp).toHaveBeenCalledWith(
      "loja-a",
      primeiro.chave,
      `${primeiro.padrao}!`,
    );
  });

  it("erro num campo não grava nada", async () => {
    const { user } = montar();
    await user.type(screen.getByLabelText("Link de avaliação no Google"), "http://x");
    await user.type(screen.getByRole("textbox", { name: primeiro.titulo }), "!");
    await user.click(screen.getByRole("button", { name: "Salvar mensagens" }));
    expect(await screen.findByText("O link precisa começar com https://")).toBeInTheDocument();
    expect(salvarModeloWhatsapp).not.toHaveBeenCalled();
    expect(salvarLinkAvaliacao).not.toHaveBeenCalled();
  });

  it("voltar ao texto padrão conta como mudança e grava o padrão", async () => {
    const onSalvo = vi.fn().mockResolvedValue(undefined);
    const { user } = renderizar(
      <ModelosWhatsappSection
        modelos={{ [primeiro.chave]: "Texto da loja" }}
        lojaId="loja-a"
        linkAvaliacao=""
        onSalvo={onSalvo}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: `Voltar ao texto padrão: ${primeiro.titulo}` }),
    );
    await user.click(screen.getByRole("button", { name: "Salvar mensagens" }));
    await waitFor(() =>
      expect(salvarModeloWhatsapp).toHaveBeenCalledWith("loja-a", primeiro.chave, primeiro.padrao),
    );
    expect(salvarModeloWhatsapp).toHaveBeenCalledTimes(1);
  });

  it("depois de salvar, mexer de novo tira o 'Mensagens salvas.'", async () => {
    const { user } = montar();
    const caixa = screen.getByRole("textbox", { name: primeiro.titulo });
    await user.type(caixa, "!");
    await user.click(screen.getByRole("button", { name: "Salvar mensagens" }));
    expect(await screen.findByText("Mensagens salvas.")).toBeInTheDocument();
    await user.type(caixa, "?");
    expect(screen.queryByText("Mensagens salvas.")).not.toBeInTheDocument();
  });

  // Revisão da #1100: o link gravou e um modelo falhou. A página precisa
  // recarregar mesmo assim, senão reabrir a seção mostra o link velho.
  it("erro no meio do salvar: o que gravou recarrega a página e o erro aparece", async () => {
    salvarModeloWhatsapp.mockRejectedValue(new Error("falha no modelo"));
    const { user, onSalvo } = montar();
    await user.type(screen.getByLabelText("Link de avaliação no Google"), "https://g.page/r/x");
    await user.type(screen.getByRole("textbox", { name: primeiro.titulo }), "!");
    await user.click(screen.getByRole("button", { name: "Salvar mensagens" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(salvarLinkAvaliacao).toHaveBeenCalled();
    expect(onSalvo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Mensagens salvas.")).not.toBeInTheDocument();
  });

  it("sem mudança nenhuma, Salvar não grava nada e diz que não havia o que salvar", async () => {
    const { user, onSalvo } = montar();
    await screen.findByLabelText("Nome da contabilidade");
    await user.click(screen.getByRole("button", { name: "Salvar mensagens" }));
    expect(await screen.findByText("Nada mudou desde o último salvar.")).toBeInTheDocument();
    expect(salvarModeloWhatsapp).not.toHaveBeenCalled();
    expect(onSalvo).not.toHaveBeenCalled();
  });
});
