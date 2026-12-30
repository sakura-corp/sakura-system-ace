import { Aviso, type TipoDeAviso } from "@/components/Aviso";
import { Botao } from "@/components/Botao";
import { SeloMovel } from "./SeloMovel";

export interface AvisoDaFaixa {
  id: string;
  tipo: TipoDeAviso;
  /** O aviso em uma ou duas palavras: é o que aparece quando ele vira selo. */
  palavra: string;
  texto: string;
  /** `grava`, como no `Botao`: desligado pra quem é "Só consulta". */
  acao?: { rotulo: string; aoTocar: () => void; grava?: boolean; ocupada?: boolean };
}

const GRAVIDADE: Record<TipoDeAviso, number> = { perigo: 0, atencao: 1, info: 2, ok: 3 };

/**
 * A faixa de aviso da tela: **um por vez**, o mais grave (no empate, o primeiro
 * da lista). Os outros viram selo embaixo dela, sem o botão. Quem precisa que a
 * ação apareça sempre põe ela no cartão, e não só aqui.
 */
export function FaixaDeAvisos({ avisos }: { avisos: readonly AvisoDaFaixa[] }) {
  const [primeiro, ...outros] = [...avisos].sort((a, b) => GRAVIDADE[a.tipo] - GRAVIDADE[b.tipo]);
  if (!primeiro) return null;
  return (
    <div className="space-y-2">
      <div data-faixa-de-aviso>
        <Aviso tipo={primeiro.tipo} role={primeiro.tipo === "perigo" ? "alert" : "status"}>
          <p className="break-words">{primeiro.texto}</p>
          {primeiro.acao && (
            <Botao
              tamanho="grande"
              grava={primeiro.acao.grava}
              ocupado={primeiro.acao.ocupada}
              onClick={primeiro.acao.aoTocar}
              // O cinza do desligado some em cima do fundo vermelho, no tema claro.
              className="mt-2 h-auto! min-h-11 shrink! whitespace-normal! py-2 disabled:text-texto-2!"
            >
              {primeiro.acao.rotulo}
            </Botao>
          )}
        </Aviso>
      </div>
      {outros.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {outros.map((aviso) => (
            <SeloMovel key={aviso.id} tipo={aviso.tipo} palavra={aviso.palavra} />
          ))}
        </div>
      )}
    </div>
  );
}
