// @vitest-environment jsdom
/** O envio adiado (#1341): nada finge que salvou, e nada salva duas vezes. */
import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import {
  criarFilaDeEnvios,
  enviarAoFechar,
  SELO_DO_ENVIO,
  TEMPO_DO_SALVO_MS,
  TEMPO_PRA_CONFERIR_MS,
  TEMPO_SEM_RESPOSTA_MS,
  useEnvios,
  type FilaDeEnvios,
  type PedidoDeEnvio,
} from "./envio";
import { SeloMovel, Tela } from "./pecas";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { onAuthStateChange: vi.fn() } },
  isSupabaseConfigured: true,
}));

const QUEDA = new TypeError("Failed to fetch");
const RECUSA = { code: "P0001", message: "Esta OS já foi faturada." };

/** O banco de mentira: guarda o que gravou de verdade. */
let banco: string[];
let fila: FilaDeEnvios;

function pedido(texto: string, extra: Partial<PedidoDeEnvio> = {}): PedidoDeEnvio {
  return {
    grupo: "os-12",
    texto,
    enviar: async () => void banco.push(texto),
    jaGravou: async () => banco.includes(texto),
    ...extra,
  };
}

const passar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Toca em "Tentar de novo" e espera a conferência. */
async function tentar(id: string) {
  void fila.tentarDeNovo(id);
  await passar(TEMPO_PRA_CONFERIR_MS);
}
const estados = () => fila.ler().envios.map((e) => e.estado);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  localStorage.clear();
  banco = [];
  fila = criarFilaDeEnvios(localStorage);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("os 5 segundos", () => {
  it("desfazer em 4,9 s cancela, e nada sai do celular", async () => {
    const id = fila.por(pedido("Pastilha"));
    await passar(4_900);
    await fila.desfazer(id);
    await passar(60_000);
    expect(banco).toEqual([]);
    expect(fila.ler().envios).toEqual([]);
    expect(localStorage).toHaveLength(0);
  });

  it("em 5,1 s já foi, e desfazer não finge que tirou", async () => {
    const id = fila.por(pedido("Pastilha"));
    await passar(5_100);
    await fila.desfazer(id);
    expect(banco).toEqual(["Pastilha"]);
    expect(estados()).toEqual(["salvo"]);
  });

  it("com o pedido a caminho, desfazer não faz nada", async () => {
    let responder = () => {};
    const id = fila.por(pedido("Pastilha", { enviar: () => new Promise<void>((r) => (responder = r)) }));
    await passar(5_100);
    await fila.desfazer(id);
    expect(estados()).toEqual(["enviando"]);
    responder();
    await passar(0);
    expect(estados()).toEqual(["salvo"]);
  });

  it("a segunda ação manda a primeira na hora, e a segunda ainda dá pra desfazer", async () => {
    fila.por(pedido("Pastilha"));
    await passar(1_000);
    const segunda = fila.por(pedido("Óleo"));
    await passar(0);
    expect(banco).toEqual(["Pastilha"]);
    await fila.desfazer(segunda);
    await passar(60_000);
    expect(banco).toEqual(["Pastilha"]);
  });

  it("sem espera vai na hora, mas nunca na frente de quem veio antes", async () => {
    let responder = () => {};
    fila.por(
      pedido("Pastilha", {
        enviar: () => new Promise<void>((r) => (responder = r)).then(() => void banco.push("Pastilha")),
      }),
    );
    fila.por(pedido("Serviço pronto", { semEspera: true }));
    await passar(1_000);
    expect(banco).toEqual([]);
    responder();
    await passar(0);
    expect(banco).toEqual(["Pastilha", "Serviço pronto"]);
  });

  it("o salvo avisa a tela e sai da fila sozinho", async () => {
    const aoSalvar = vi.fn();
    fila.por(pedido("Km", { semEspera: true, aoSalvar }));
    await passar(0);
    expect(aoSalvar).toHaveBeenCalledOnce();
    expect(estados()).toEqual(["salvo"]);
    await passar(TEMPO_DO_SALVO_MS);
    expect(fila.ler().envios).toEqual([]);
  });

  it("um defeito no aoSalvar não vira 'Não salvou'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fila.por(pedido("Km", { semEspera: true, aoSalvar: () => { throw new Error("tela"); } }));
    await passar(0);
    expect(estados()).toEqual(["salvo"]);
  });
});

describe("fechar o app no meio", () => {
  it.each([
    ["fechar", () => window.dispatchEvent(new Event("pagehide"))],
    [
      "trocar de app",
      () => {
        vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
        document.dispatchEvent(new Event("visibilitychange"));
      },
    ],
  ])("%s em 2 s grava", async (_nome, sair) => {
    const desligar = enviarAoFechar(fila);
    fila.por(pedido("Pastilha"));
    await passar(2_000);
    sair();
    await passar(0);
    expect(banco).toEqual(["Pastilha"]);
    desligar();
    vi.restoreAllMocks();
  });

  it("se morreu antes de confirmar, avisa ao abrir; dispensado, não volta", async () => {
    fila.por(pedido("Pastilha na OS 12", { enviar: () => new Promise(() => {}) }));
    await passar(5_100);
    const reaberta = criarFilaDeEnvios(localStorage);
    expect(reaberta.ler().interrompidos).toMatchObject([{ texto: "Pastilha na OS 12" }]);
    reaberta.dispensarInterrompido(reaberta.ler().interrompidos[0].id);
    expect(criarFilaDeEnvios(localStorage).ler().interrompidos).toEqual([]);
  });

  it("o que salvou não avisa ao abrir", async () => {
    fila.por(pedido("Pastilha"));
    await passar(5_100);
    expect(criarFilaDeEnvios(localStorage).ler().interrompidos).toEqual([]);
  });

  it("celular que não deixa guardar envia do mesmo jeito", async () => {
    const negar = () => {
      throw new Error("negado");
    };
    fila = criarFilaDeEnvios({ length: 1, key: negar, getItem: negar, setItem: negar, removeItem: negar });
    fila.por(pedido("Pastilha"));
    await passar(5_100);
    expect(estados()).toEqual(["salvo"]);
  });
});

describe("com a rede falhando", () => {
  it("não chegou ao banco: tentar de novo salva uma vez só, mesmo com toque duplo", async () => {
    let rede = false;
    const enviar = async () => {
      if (!rede) throw QUEDA;
      banco.push("Pastilha");
    };
    const jaGravou = vi.fn(async () => banco.includes("Pastilha"));
    const id = fila.por(pedido("Pastilha", { enviar, jaGravou }));
    await passar(5_100);
    expect(estados()).toEqual(["nao_salvou"]);
    expect(fila.ler().envios[0].erro).toMatch(/conexão/i);
    rede = true;
    void fila.tentarDeNovo(id);
    await tentar(id);
    expect(jaGravou).toHaveBeenCalledOnce();
    expect(banco).toEqual(["Pastilha"]);
    expect(estados()).toEqual(["salvo"]);
  });

  it("gravou e a resposta se perdeu: tentar de novo não duplica o item", async () => {
    const enviar = vi.fn(async () => {
      banco.push("Pastilha");
      throw QUEDA;
    });
    const id = fila.por(pedido("Pastilha", { enviar }));
    await passar(5_100);
    expect(estados()).toEqual(["nao_salvou"]);
    await tentar(id);
    expect(enviar).toHaveBeenCalledOnce();
    expect(banco).toEqual(["Pastilha"]);
    expect(estados()).toEqual(["salvo"]);
  });

  it("gravou e a resposta se perdeu: tirar não finge que tirou", async () => {
    const id = fila.por(
      pedido("Pastilha", {
        enviar: async () => {
          banco.push("Pastilha");
          throw QUEDA;
        },
      }),
    );
    await passar(5_100);
    void fila.desfazer(id);
    await passar(TEMPO_PRA_CONFERIR_MS);
    expect(estados()).toEqual(["salvo"]);
  });

  it("sem conseguir conferir, não manda de novo", async () => {
    const enviar = vi.fn(async () => Promise.reject(QUEDA));
    const id = fila.por(pedido("Pastilha", { enviar, jaGravou: () => Promise.reject(QUEDA) }));
    await passar(5_100);
    await tentar(id);
    expect(enviar).toHaveBeenCalledOnce();
    expect(estados()).toEqual(["nao_salvou"]);
  });

  it("o banco recusou: tira sem perguntar", async () => {
    const jaGravou = vi.fn(async () => false);
    const id = fila.por(pedido("Pastilha", { enviar: () => Promise.reject(RECUSA), jaGravou }));
    await passar(5_100);
    expect(fila.ler().envios[0].erro).toBe(RECUSA.message);
    await fila.desfazer(id);
    expect(jaGravou).not.toHaveBeenCalled();
    expect(fila.ler().envios).toEqual([]);
  });

  it.each([{ message: "Bad Gateway" }, { code: "", message: "x" }, { code: "08006", message: "x" }])(
    "erro que não prova recusa (%o) confere antes",
    async (erro) => {
      const jaGravou = vi.fn(async () => true);
      const id = fila.por(pedido("Pastilha", { enviar: () => Promise.reject(erro), jaGravou }));
      await passar(5_100);
      await tentar(id);
      expect(jaGravou).toHaveBeenCalledOnce();
    },
  );

  it("rede pendurada: para de dizer 'Enviando', solta a fila e não manda outro por cima", async () => {
    let responder = () => {};
    const enviar = vi.fn(() => new Promise<void>((r) => (responder = r)));
    const id = fila.por(pedido("Pastilha", { enviar }));
    fila.por(pedido("Óleo", { grupo: "os-13" }));
    await passar(TEMPO_SEM_RESPOSTA_MS);
    expect(fila.ler().envios[0].estado).toBe("nao_salvou");
    expect(banco).toEqual(["Óleo"]);
    await tentar(id);
    expect(enviar).toHaveBeenCalledOnce();
    // A resposta atrasada chega: salvou.
    responder();
    await passar(0);
    expect(fila.ler().envios.find((e) => e.id === id)?.estado).toBe("salvo");
  });
});

describe("as corridas que a revisão achou", () => {
  /** Um pedido que só responde quando o teste manda. */
  function preso() {
    let sim = () => {};
    let nao: (erro: unknown) => void = () => {};
    const enviar = vi.fn(() => new Promise<void>((s, n) => ((sim = s), (nao = n))));
    return { enviar, sim: () => sim(), nao: (erro: unknown) => nao(erro) };
  }

  it("o pedido entra e cai durante a conferência: o 'não' velho não duplica", async () => {
    const rede = preso();
    let responder: (entrou: boolean) => void = () => {};
    const jaGravou = () => new Promise<boolean>((r) => (responder = r));
    const id = fila.por(pedido("Pastilha", { semEspera: true, enviar: rede.enviar, jaGravou }));
    await passar(TEMPO_SEM_RESPOSTA_MS);
    void fila.tentarDeNovo(id);
    await passar(0);
    rede.nao(QUEDA);
    await passar(0);
    responder(false);
    await passar(TEMPO_PRA_CONFERIR_MS);
    expect(rede.enviar).toHaveBeenCalledOnce();
    expect(estados()).toEqual(["nao_salvou"]);
  });

  it("a resposta perdida que chega depois não desmente o 'Salvo'", async () => {
    const rede = preso();
    const id = fila.por(pedido("Pastilha", { semEspera: true, enviar: rede.enviar, jaGravou: async () => true }));
    await passar(TEMPO_SEM_RESPOSTA_MS);
    await tentar(id);
    rede.nao(QUEDA);
    await passar(0);
    expect(estados()).toEqual(["salvo"]);
  });

  it("logo depois da queda, espera o pedido assentar antes de conferir", async () => {
    const enviar = vi.fn(async () => {
      // Chegou ao servidor, esperou a trava da OS e gravou 2 s depois da queda.
      setTimeout(() => banco.push("Pastilha"), 2_000);
      throw QUEDA;
    });
    const id = fila.por(pedido("Pastilha", { semEspera: true, enviar }));
    await passar(0);
    await tentar(id);
    expect(enviar).toHaveBeenCalledOnce();
    expect(estados()).toEqual(["salvo"]);
  });

  it("conferência que não responde devolve os botões", async () => {
    const jaGravou = vi.fn(() => new Promise<boolean>(() => {}));
    const id = fila.por(pedido("Pastilha", { semEspera: true, enviar: () => Promise.reject(QUEDA), jaGravou }));
    await passar(0);
    await tentar(id);
    expect(fila.ler().envios[0].erro).toMatch(/Conferindo/);
    await passar(TEMPO_SEM_RESPOSTA_MS);
    expect(fila.ler().envios[0].erro).not.toMatch(/Conferindo/);
    await tentar(id);
    expect(jaGravou).toHaveBeenCalledTimes(2);
  });

  it("a mesma peça duas vezes: a segunda caiu, e a primeira não passa por ela", async () => {
    let rede = true;
    const pastilha = () =>
      pedido("Pastilha", {
        antes: async () => banco.length,
        enviar: async () => {
          if (!rede) throw QUEDA;
          banco.push("Pastilha");
        },
        jaGravou: async (quantos) => banco.length > (quantos as number),
      });
    fila.por(pastilha());
    const segunda = fila.por(pastilha());
    await passar(1_000);
    rede = false;
    await passar(4_100);
    expect(banco).toHaveLength(1);
    rede = true;
    await tentar(segunda);
    expect(banco).toHaveLength(2);
  });

  it("fechar em 2 s envia sem esperar outra leitura do banco", async () => {
    const enviar = vi.fn(async () => {});
    const antes = vi.fn().mockResolvedValueOnce([]).mockReturnValue(new Promise(() => {}));
    fila.por(pedido("Pastilha", { antes, enviar }));
    await passar(2_000);
    fila.enviarJa();
    await passar(0);
    expect(enviar).toHaveBeenCalledOnce();
  });

  it("a foto que chega depois da vez não serve: poderia já ter o próprio item", async () => {
    const leituras: ((foto: string) => void)[] = [];
    const jaGravou = vi.fn(async () => true);
    const id = fila.por(
      pedido("Pastilha", {
        antes: () => new Promise((r) => leituras.push(r)),
        enviar: () => Promise.reject(QUEDA),
        jaGravou,
      }),
    );
    await passar(5_100);
    leituras[1]("da vez");
    await passar(0);
    leituras[0]("atrasada");
    await tentar(id);
    expect(jaGravou).toHaveBeenCalledWith("da vez");
  });

  it("o velho que volta pro fim da fila também não cobre o novo", async () => {
    const lento = preso();
    let rede = false;
    const km = (valor: string) =>
      pedido(valor, {
        semEspera: true,
        enviar: async () => {
          if (!rede) throw QUEDA;
          banco.push(valor);
        },
      });
    const velho = fila.por(km("50000"));
    await passar(TEMPO_PRA_CONFERIR_MS);
    rede = true;
    fila.por(pedido("outra OS", { grupo: "os-13", semEspera: true, enviar: lento.enviar }));
    const novo = fila.por(km("50100"));
    await tentar(velho);
    lento.sim();
    await passar(0);
    expect(banco).toEqual(["50000"]);
    await tentar(novo);
    expect(banco).toEqual(["50000", "50100"]);
  });

  it("pedido pendurado: a conferência solta, e o toque seguinte manda", async () => {
    let vez = 0;
    const enviar = vi.fn((sinal: AbortSignal) => {
      if (vez++ > 0) return Promise.resolve(banco.push("Pastilha"));
      return new Promise((_, cair) => sinal.addEventListener("abort", () => cair(sinal.reason)));
    });
    const id = fila.por(pedido("Pastilha", { semEspera: true, enviar }));
    await passar(TEMPO_SEM_RESPOSTA_MS);
    await tentar(id);
    expect(enviar).toHaveBeenCalledOnce();
    expect(fila.ler().envios[0].erro).toMatch(/A resposta não chegou/);
    await tentar(id);
    expect(banco).toEqual(["Pastilha"]);
    expect(estados()).toEqual(["salvo"]);
  });

  it("o banco recusou: a próxima tentativa tira foto nova", async () => {
    const antes = vi.fn().mockResolvedValueOnce("velha").mockResolvedValueOnce("nova");
    const enviar = vi.fn().mockRejectedValueOnce(RECUSA).mockRejectedValue(QUEDA);
    const jaGravou = vi.fn(async () => true);
    const id = fila.por(pedido("Pastilha", { semEspera: true, antes, enviar, jaGravou }));
    await passar(0);
    await tentar(id);
    await tentar(id);
    expect(jaGravou).toHaveBeenCalledWith("nova");
  });

  it("sem conseguir a foto, nada é enviado, e tentar de novo não precisa conferir", async () => {
    const enviar = vi.fn(async () => {});
    const jaGravou = vi.fn(async () => true);
    const antes = vi.fn().mockRejectedValueOnce(QUEDA).mockResolvedValue([]);
    const id = fila.por(pedido("Pastilha", { semEspera: true, antes, enviar, jaGravou }));
    await passar(0);
    expect(estados()).toEqual(["nao_salvou"]);
    expect(enviar).not.toHaveBeenCalled();
    await tentar(id);
    expect(jaGravou).not.toHaveBeenCalled();
    expect(enviar).toHaveBeenCalledOnce();
  });

  it("o km velho que não salvou nunca cobre o novo, e segura só a OS dele", async () => {
    let rede = false;
    const km = (valor: string) =>
      pedido(valor, {
        semEspera: true,
        enviar: async () => {
          if (!rede) throw QUEDA;
          banco.push(valor);
        },
      });
    const velho = fila.por(km("50000"));
    await passar(0);
    rede = true;
    const novo = fila.por(km("50100"));
    fila.por(pedido("outra OS", { grupo: "os-13", semEspera: true }));
    await passar(0);
    expect(banco).toEqual(["outra OS"]);
    expect(fila.ler().envios[1].erro).toMatch(/anterior/);
    await tentar(velho);
    await tentar(novo);
    expect(banco).toEqual(["outra OS", "50000", "50100"]);
  });
});

describe("desfazer depois de salvo", () => {
  it("o 'Serviço pronto' volta pela transição de volta", async () => {
    const voltar = pedido("Voltou pra oficina");
    const id = fila.por(pedido("Serviço pronto", { semEspera: true, voltar }));
    await passar(0);
    await fila.desfazer(id);
    await passar(0);
    expect(banco).toEqual(["Serviço pronto", "Voltou pra oficina"]);
  });
});

describe("trocar de operador", () => {
  it("nada do anterior é mandado, e o que não salvou vira aviso", async () => {
    fila.por(pedido("Pastilha"));
    fila.trocarDeOperador();
    await passar(60_000);
    expect(banco).toEqual([]);
    expect(fila.ler()).toMatchObject({ envios: [], interrompidos: [{ texto: "Pastilha" }] });
  });

  it("um pedido preso do anterior não segura o próximo; se ele entrar, o aviso some", async () => {
    let responder = () => {};
    fila.por(pedido("Pastilha", { semEspera: true, enviar: () => new Promise<void>((r) => (responder = r)) }));
    await passar(0);
    fila.trocarDeOperador();
    fila.por(pedido("Óleo", { semEspera: true }));
    await passar(0);
    expect(banco).toEqual(["Óleo"]);
    responder();
    await passar(0);
    expect(fila.ler().interrompidos).toEqual([]);
  });
});

describe("na tela", () => {
  /** Uma OS como a da onda 2: o total sai só do que o banco tem. */
  function Os() {
    const { envios, aviso } = useEnvios(fila);
    return (
      <Tela titulo="OS 12" aviso={aviso}>
        <p>Total: {banco.length} item(ns)</p>
        {envios.map((e) => (
          <SeloMovel key={e.id} {...SELO_DO_ENVIO[e.estado]} />
        ))}
      </Tela>
    );
  }
  const topo = () => screen.getByRole("status");

  it("enviando com Desfazer, depois salvo; o total só conta o que salvou", async () => {
    renderizar(<Os />);
    act(() => void fila.por(pedido("Pastilha na OS 12")));
    expect(topo()).toHaveTextContent("EnviandoPastilha na OS 12");
    expect(screen.getByRole("button", { name: "Desfazer" })).toBeInTheDocument();
    expect(screen.getByText("Total: 0 item(ns)")).toBeInTheDocument();
    await passar(5_100);
    expect(topo()).toHaveTextContent("SalvoPastilha na OS 12");
    expect(screen.queryByRole("button", { name: "Desfazer" })).not.toBeInTheDocument();
    expect(screen.getByText("Total: 1 item(ns)")).toBeInTheDocument();
  });

  it("não salvou: selo, motivo, os dois botões, e nenhum X pra esconder", async () => {
    renderizar(<Os />);
    act(() => void fila.por(pedido("Pastilha", { enviar: () => Promise.reject(RECUSA), rotuloTirar: "Tirar da OS" })));
    fireEvent.click(screen.getByRole("button", { name: "Fechar o aviso" }));
    expect(topo()).toBeEmptyDOMElement();
    await passar(5_100);
    // O aviso fechado reabre na falha.
    expect(topo()).toHaveTextContent("Não salvouPastilhaEsta OS já foi faturada.");
    expect(screen.getAllByText("Não salvou")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fechar o aviso" })).not.toBeInTheDocument();
    expect(screen.getByText("Total: 0 item(ns)")).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Tirar da OS" })));
    expect(topo()).toBeEmptyDOMElement();
  });

  it("o que o app fechou no meio aparece ao abrir, e dá pra dispensar", () => {
    fila.por(pedido("Pastilha na OS 12"));
    fila = criarFilaDeEnvios(localStorage);
    renderizar(<Os />);
    expect(topo()).toHaveTextContent("ConfiraPastilha na OS 12O app fechou antes de confirmar.");
    fireEvent.click(screen.getByRole("button", { name: "Fechar o aviso" }));
    expect(topo()).toBeEmptyDOMElement();
  });
});
