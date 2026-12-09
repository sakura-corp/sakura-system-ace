// @vitest-environment jsdom
/**
 * O "Ver a nota" da Central do dia abre Notas fiscais na aba da nota e com a
 * linha dela em destaque (#856): a Central manda `{ verNotaId, tipoDaNota }`
 * no `state` da navegação. A nota sumida cai na lista normal com um aviso, e
 * o pedido vale uma vez só: voltar pra tela não destaca de novo.
 */
import { render, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, waitFor } from "@/testes/tela";
import { avisosAtuais, limparAvisos } from "@/lib/avisoQueSome";
import type { NotaFiscalArquivo, TipoNotaFiscal } from "@/types/notaFiscal";

const listarArquivos = vi.hoisted(() => vi.fn());
vi.mock("@/lib/notasFiscais", () => ({
  baixarArquivo: vi.fn(),
  baixarZipDoMes: vi.fn(),
  enviarArquivo: vi.fn(),
  excluirArquivo: vi.fn(),
  gerarPacoteContabilidade: vi.fn(),
  listarArquivos,
  listarOrdensParaNotas: async () => [],
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("./CancelarNotaModal", () => ({ CancelarNotaModal: () => null }));
vi.mock("./NotaFiscalVisualModal", () => ({ NotaFiscalVisualModal: () => null }));
vi.mock("./VerDanfeModal", () => ({ VerDanfeModal: () => null }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador: { id: "op", admin: true, permissoes: [] }, lojaAtual: { id: "loja", nome: "Loja" } }),
}));

const { NotasFiscaisPage } = await import("./NotasFiscaisPage");

function nota(id: string, tipo: TipoNotaFiscal, competencia: string, status = "autorizado"): NotaFiscalArquivo {
  return {
    id, tipo, competencia, status, loja_id: "loja", nome_arquivo: `${id}.xml`, storage_path: `x/${id}.xml`,
    ordem_servico_id: null, operador_id: null, criado_em: `${competencia}T12:00:00.000Z`,
    origem: "automatica", numero: id.toUpperCase(), chave_acesso: null, focus_nfe_ref: "ref",
  } as NotaFiscalArquivo;
}

function Menu() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => navigate("/outra")}>ir pra outra tela</button>
      <button onClick={() => navigate(-1)}>voltar do navegador</button>
    </>
  );
}

function montar(state: unknown) {
  render(
    <MemoryRouter initialEntries={["/", { pathname: "/notas-fiscais", state }]} initialIndex={1}>
      <Menu />
      <Routes>
        <Route path="/notas-fiscais" element={<NotasFiscaisPage />} />
        <Route path="*" element={<p>outra tela</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

/** A linha em destaque (`aria-current`), se houver. */
function linhaDestacada() {
  return screen.queryByRole("listitem", { current: true });
}

beforeEach(() => {
  vi.clearAllMocks();
  limparAvisos();
  listarArquivos.mockImplementation(async (tipo: TipoNotaFiscal) =>
    tipo === "nfe"
      ? [nota("p1", "nfe", "2026-11-01")]
      : [
          nota("s1", "nfse", "2026-11-01"),
          // De outubro: a lista abre no mês mais novo (novembro).
          nota("s2", "nfse", "2026-10-01", "erro_autorizacao"),
        ],
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Notas fiscais: o pedido da Central (#856)", () => {
  it("abre na aba da nota (NFS-e), no mês dela, com a linha em destaque", async () => {
    montar({ verNotaId: "s2", tipoDaNota: "nfse" });
    await waitFor(() => expect(linhaDestacada()).not.toBeNull());
    expect(screen.getByRole("tab", { name: "Notas dos serviços (NFS-e)" })).toHaveAttribute("aria-selected", "true");
    expect(within(linhaDestacada()!).getByText(/S2/)).toBeInTheDocument();
    // Só uma linha destacada.
    expect(screen.getAllByRole("listitem").filter((li) => li.getAttribute("aria-current") === "true")).toHaveLength(1);
    expect(screen.getByLabelText("Mês das notas")).toHaveValue("2026-10");
  });

  it("nota depois da 50ª linha do mês (a lista corta em 50): aparece destacada mesmo assim", async () => {
    // Visto no programa com os dados de demonstração: a nota manual ficava
    // escondida atrás do "Ver todos".
    const muitas = Array.from({ length: 60 }, (_, i) => nota(`m${i}`, "nfse", "2026-11-01"));
    listarArquivos.mockImplementation(async (tipo: TipoNotaFiscal) =>
      tipo === "nfse" ? [...muitas, nota("ultima", "nfse", "2026-11-01", "erro_autorizacao")] : [],
    );
    montar({ verNotaId: "ultima", tipoDaNota: "nfse" });
    await waitFor(() => expect(linhaDestacada()).not.toBeNull());
    expect(within(linhaDestacada()!).getByText(/ULTIMA/)).toBeInTheDocument();
  });

  it("nota que não existe mais: lista normal da aba, sem destaque, com o aviso", async () => {
    montar({ verNotaId: "sumiu", tipoDaNota: "nfse" });
    await screen.findByText(/S1/);
    await waitFor(() =>
      expect(avisosAtuais().map((a) => a.texto)).toContain("Não achei essa nota: ela pode ter sido excluída."),
    );
    expect(linhaDestacada()).toBeNull();
  });

  it("sem pedido, abre nas peças e sem destaque (como sempre)", async () => {
    montar(null);
    await screen.findByText(/P1/);
    expect(screen.getByRole("tab", { name: "Notas das peças (NFC-e)" })).toHaveAttribute("aria-selected", "true");
    expect(linhaDestacada()).toBeNull();
  });

  it("voltar pra tela não destaca de novo", async () => {
    montar({ verNotaId: "s2", tipoDaNota: "nfse" });
    const user = userEvent.setup();
    await waitFor(() => expect(linhaDestacada()).not.toBeNull());
    await user.click(screen.getByRole("button", { name: "ir pra outra tela" }));
    await screen.findByText("outra tela");
    await user.click(screen.getByRole("button", { name: "voltar do navegador" }));
    await screen.findByText(/P1/);
    expect(linhaDestacada()).toBeNull();
    expect(screen.getByRole("tab", { name: "Notas das peças (NFC-e)" })).toHaveAttribute("aria-selected", "true");
  });
});
