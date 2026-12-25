// @vitest-environment jsdom
/**
 * #1327: a OS de quem não tem "Ver custo e lucro". O item pode ainda trazer o
 * custo na linha (banco antes da 0118): a tela não mostra, e salvar não apaga.
 */
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, userEvent, waitFor } from "@/testes/tela";
import type { ItemOS } from "@/types/os";
import { podeVerCusto, type Operador } from "@/types/operador";

let operador: Partial<Operador> = {};
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual: { id: "l", nome: "Loja" } }),
}));
const buscarCustoDasOrdens = vi.fn<(...a: unknown[]) => Promise<Map<string, unknown>>>(async () => new Map());
vi.mock("@/lib/caixa", () => ({ buscarCustoDasOrdens: (...a: unknown[]) => buscarCustoDasOrdens(...a) }));
const listarPecas = vi.fn(async () => []);
vi.mock("@/lib/pecas", () => ({ listarPecas: () => listarPecas() }));

const { useCustosDoLucro } = await import("./useCustosDoLucro");
const { ItemExistenteRow } = await import("./ItemExistenteRow");
const { osParaConferir } = await import("./conferenciaDaOrdem");
const { ApoioDoTotal } = await import("./campos/TotalELucro");

const semChave = { id: "op", admin: false, permissoes: ["ordens_servico", "estoque"] } as Partial<Operador>;
const comChave = { ...semChave, permissoes_finas: ["ver_custo"] } as Partial<Operador>;
const item = {
  id: "i1", ordem_servico_id: "o1", tipo: "peca", peca_id: null, servico_id: null, tecnico_id: null,
  descricao: "Palheta", quantidade: 1, preco_unitario: 100, desconto: 0, custo_unitario: 40,
} as ItemOS;

beforeEach(() => {
  buscarCustoDasOrdens.mockClear();
  listarPecas.mockClear();
});

describe("quem vê custo (#1327)", () => {
  it("a chave, Relações, Funcionários e o administrador; mais ninguém", () => {
    const op = (dados: object) => ({ admin: false, permissoes: [], ...dados }) as unknown as Operador;
    expect(podeVerCusto(op({ permissoes_finas: ["ver_custo"] }))).toBe(true);
    expect(podeVerCusto(op({ permissoes: ["relatorios"] }))).toBe(true);
    expect(podeVerCusto(op({ permissoes: ["funcionarios"] }))).toBe(true);
    expect(podeVerCusto(op({ admin: true }))).toBe(true);
    expect(podeVerCusto(op({ permissoes: ["ordens_servico", "caixa", "estoque"] }))).toBe(false);
    expect(podeVerCusto(null)).toBe(false);
  });

  it("o rodapé sem a permissão não pede o custo nem o das peças", async () => {
    operador = semChave;
    const ordem = { id: "o1" } as never;
    const { result } = renderHook(() => useCustosDoLucro(ordem));
    await waitFor(() => expect(result.current.calculando).toBe(false));
    expect(result.current.verCusto).toBe(false);
    expect(result.current.custoPeca).toBeNull();
    expect(buscarCustoDasOrdens).not.toHaveBeenCalled();
    expect(listarPecas).not.toHaveBeenCalled();
  });

  it("o rodapé diz por que não há sobra", () => {
    renderizar(<ApoioDoTotal lucro={{ lucro: null, falta: "sem-permissao" }} />);
    expect(screen.getByText('sobra prevista: só com "Ver custo e lucro"')).toBeTruthy();
  });

  const linha = (onSalvar = vi.fn()) =>
    renderizar(
      <ItemExistenteRow item={item} pecas={[]} servicos={[]} funcionarios={[]} permitePecaAvulsa podeEditar onSalvar={onSalvar} />,
    );

  it("o custo da linha não aparece, e salvar não manda (nem apaga) o custo", async () => {
    operador = semChave;
    const salvar = vi.fn();
    linha(salvar);
    expect(screen.queryByText(/custo R\$/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Editar" }));
    const campo = screen.getByLabelText("Custo (opcional)");
    expect(campo).toHaveValue(null);
    expect(campo).toBeDisabled();
    expect(screen.getByText(/Fica o que já está gravado/)).toBeTruthy();
    await userEvent.type(campo, "0");
    await userEvent.click(screen.getByRole("button", { name: "Salvar item" }));
    await waitFor(() => expect(salvar).toHaveBeenCalled());
    expect(salvar.mock.calls[0][1]).not.toHaveProperty("custo_unitario");
  });

  it("a conferência não usa o custo da linha de quem não vê (banco antes da 0118)", () => {
    const dados = {
      ordem: { tipo: "os", itens: [item] } as never, veiculoId: "v", kmEntrada: "1", pecas: [], custoPeca: null, custoServico: new Map(),
    };
    expect(osParaConferir({ ...dados, verCusto: false }).itens[0].preco_custo).toBeUndefined();
    expect(osParaConferir({ ...dados, verCusto: true }).itens[0].preco_custo).toBe(40);
  });

  it("com a permissão o custo aparece e vai no salvar", async () => {
    operador = comChave;
    const salvar = vi.fn();
    linha(salvar);
    expect(screen.getByText(/custo R\$/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Editar" }));
    await userEvent.click(screen.getByRole("button", { name: "Salvar item" }));
    await waitFor(() => expect(salvar).toHaveBeenCalled());
    expect(salvar.mock.calls[0][1]).toHaveProperty("custo_unitario", 40);
  });
});
