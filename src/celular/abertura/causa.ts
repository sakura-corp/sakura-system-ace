import { conexaoAtual } from "@/lib/conexao";

/** Por que o app não abriu. `demorou`: tudo responde, só não terminou a tempo. */
export type Causa = "sem_internet" | "oficina" | "demorou";

/** Quanto cada conferência espera. Cabe dentro do tempo limite da abertura. */
export const TEMPO_DA_CONFERENCIA_MS = 3_000;

async function perguntar(endereco: string, opcoes: RequestInit): Promise<Response | null> {
  try {
    return await fetch(endereco, {
      ...opcoes,
      cache: "no-store",
      signal: AbortSignal.timeout(TEMPO_DA_CONFERENCIA_MS),
    });
  } catch {
    return null;
  }
}

/**
 * Descobre a causa provável perguntando a dois lugares: o banco da oficina e o
 * site de onde este app veio. O navegador sozinho não sabe: com o wi-fi ligado
 * e sem internet ele jura que está conectado. Nada é perguntado a terceiros.
 */
export async function descobrirCausa(): Promise<Causa> {
  if (navigator.onLine === false) return "sem_internet";
  const conexao = conexaoAtual();
  const site = new URL("./", window.location.href);
  site.searchParams.set("conferir", String(Date.now()));
  const [oficina, internet] = await Promise.all([
    conexao ? perguntar(`${conexao.url}/auth/v1/health`, { headers: { apikey: conexao.chave } }) : null,
    perguntar(site.href, { method: "HEAD" }),
  ]);
  // Do banco só vale o "tudo certo": defeito ou chave recusada não abre o app.
  if (oficina?.ok) return "demorou";
  return internet ? "oficina" : "sem_internet";
}
