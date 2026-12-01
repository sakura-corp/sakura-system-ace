import { useLayoutEffect, useMemo, useRef, useState } from "react";

export interface OpcaoCombobox {
  valor: string;
  rotulo: string;
}

interface ComboboxProps {
  opcoes: OpcaoCombobox[];
  valor: string;
  onMudar: (valor: string) => void;
  placeholder?: string;
  /** Rótulo do item "nenhum" (ex: "Sem categoria") — some vazio (`""`) como valor. */
  opcaoVazia?: string;
  desabilitado?: boolean;
  className?: string;
  /**
   * A altura do campo: `normal` é a dos outros campos do formulário (44 px);
   * `filtro` é a dos filtros em cima de uma lista (38 px), e também a dos
   * formulários que ainda usam o campo antigo (os da OS), pra casar com os
   * campos do lado.
   */
  tamanho?: "normal" | "filtro";
  id?: string;
  /**
   * Quando `true`, o campo não fica preso à lista de `opcoes`: se o que foi
   * digitado não bater com nenhuma opção, o texto digitado vira o próprio
   * valor ao sair do campo (ex: marca de veículo — a lista é só sugestão,
   * não cadastro fechado). Sem essa flag, sair do campo sem escolher uma
   * opção da lista desfaz o que foi digitado (comportamento de sempre).
   */
  permitirLivre?: boolean;
  /**
   * Botão fixo no fim da lista, pra uma ação que não é "escolher uma das
   * opções" — hoje o "+ Cadastrar novo cliente/veículo" da abertura de OS.
   * Fica no fim de propósito: quem procurou e não achou já rolou a lista
   * inteira, e é exatamente aí que a vontade de cadastrar aparece. Continua
   * aparecendo quando a busca não acha nada, que é o momento em que ele mais
   * importa.
   */
  acaoExtra?: { rotulo: string; onAcionar: () => void };
}

// Remove acento pra busca em português não exigir digitar "ç"/"ã" certinho
// (ex: "pneu" já acha "Pneus").
const CODIGO_MARCA_DIACRITICA_INICIO = 0x0300;
const CODIGO_MARCA_DIACRITICA_FIM = 0x036f;

function normalizar(texto: string): string {
  return Array.from(texto.normalize("NFD"))
    .filter((caractere) => {
      const codigo = caractere.codePointAt(0) ?? 0;
      return codigo < CODIGO_MARCA_DIACRITICA_INICIO || codigo > CODIGO_MARCA_DIACRITICA_FIM;
    })
    .join("")
    .toLowerCase();
}

// A lista aberta (#1236). Ela é desenhada `fixed`, por cima de tudo, na posição
// do campo: presa dentro do corpo de uma janela (que rola), ela saía cortada,
// e só o pedaço que cabia aparecia. Continua DENTRO do campo no HTML (não vai
// pra um portal no `body`), de propósito: o "saiu do campo?" do `onBlur`, a
// trava do Tab do `Modal` e o Enter do balcão (que acha o `<form>` pelo
// `closest`) dependem disso.
const ALTURA_MAXIMA_DA_LISTA = 240; // a do antigo `max-h-60`
const ESPACO_ATE_O_CAMPO = 4; // o do antigo `mt-1`
const FOLGA_DA_BORDA_DA_TELA = 8;

function campoForaDeVista(campo: HTMLElement, r: DOMRect): boolean {
  for (let caixa = campo.parentElement; caixa; caixa = caixa.parentElement) {
    const estilo = getComputedStyle(caixa);
    if (estilo.overflowX === "visible" && estilo.overflowY === "visible") continue;
    const c = caixa.getBoundingClientRect();
    if (r.bottom <= c.top || r.top >= c.bottom || r.right <= c.left || r.left >= c.right) {
      return true;
    }
  }
  return false;
}

/**
 * Põe a lista no lugar, direto no elemento (sem passar pelo estado do React:
 * a conta depende de medir a lista já posicionada).
 *
 * O cuidado que a revisão achou: `fixed` nem sempre conta a partir da tela.
 * Um ancestral com `backdrop-filter`, `filter` ou `transform` vira a referência
 * dele: o fundo da janela (que, no Windows instalado, começa 40 px abaixo do
 * topo, embaixo da barra própria; na demonstração, mais embaixo ainda), o
 * `sakura-card` de uma página, e a janela ou a tela durante a animação de
 * entrada. Então: posiciona pela tela, mede onde a lista caiu de verdade e
 * desconta a diferença. Vale pra qualquer referência, sem precisar saber qual.
 */
function posicionarLista(campo: HTMLElement, lista: HTMLElement) {
  const r = campo.getBoundingClientRect();
  const alturaDaTela = document.documentElement.clientHeight || window.innerHeight;
  // `scrollHeight` conta o conteúdo inteiro, mesmo com a altura limitada. O
  // jsdom (testes) não mede nada e devolve 0: aí vale a altura máxima.
  const precisa = Math.min(ALTURA_MAXIMA_DA_LISTA, lista.scrollHeight || ALTURA_MAXIMA_DA_LISTA);
  const espacoEmbaixo = alturaDaTela - r.bottom - ESPACO_ATE_O_CAMPO - FOLGA_DA_BORDA_DA_TELA;
  const espacoEmCima = r.top - ESPACO_ATE_O_CAMPO - FOLGA_DA_BORDA_DA_TELA;
  // Pra cima só quando embaixo não cabe E em cima tem mais espaço: perto do
  // fim da janela, a lista inteira aparece em vez de passar da tela.
  const praCima = espacoEmbaixo < precisa && espacoEmCima > espacoEmbaixo;
  const espaco = Math.max(praCima ? espacoEmCima : espacoEmbaixo, 0);

  // Onde a lista tem que aparecer, contado a partir da tela.
  const esquerda = r.left;
  const bordaColada = praCima ? r.top - ESPACO_ATE_O_CAMPO : r.bottom + ESPACO_ATE_O_CAMPO;

  const s = lista.style;
  s.position = "fixed";
  // O campo rolou pra fora da área visível (do corpo da janela, por exemplo):
  // a lista some junto, em vez de ficar flutuando sem o campo.
  s.visibility = campoForaDeVista(campo, r) ? "hidden" : "";
  s.width = `${r.width}px`;
  s.maxHeight = `${Math.min(ALTURA_MAXIMA_DA_LISTA, espaco)}px`;
  s.left = `${esquerda}px`;
  if (praCima) {
    s.top = "";
    s.bottom = `${alturaDaTela - bordaColada}px`;
  } else {
    s.bottom = "";
    s.top = `${bordaColada}px`;
  }

  // Mede onde caiu e desconta a diferença da referência. Sem largura medida
  // (jsdom, ou a lista ainda não desenhada), não há o que corrigir.
  const caiu = lista.getBoundingClientRect();
  if (caiu.width === 0) return;
  const dx = caiu.left - esquerda;
  const dy = (praCima ? caiu.bottom : caiu.top) - bordaColada;
  if (Math.abs(dx) > 0.5) s.left = `${esquerda - dx}px`;
  if (Math.abs(dy) > 0.5) {
    if (praCima) s.bottom = `${alturaDaTela - bordaColada + dy}px`;
    else s.top = `${bordaColada - dy}px`;
  }
}

// Select "de verdade" (nativo) some depois de escolher — a usuária pediu pra
// continuar mostrando a lista completa ao abrir, mas também deixar digitar
// pra filtrar (nenhum <select> HTML faz isso ao mesmo tempo). Sem biblioteca
// externa: input de texto + painel de opções, filtrado localmente por
// `opcoes` (poucas centenas de itens no máximo neste app, sem precisar de
// paginação/virtualização).
export function Combobox({
  opcoes,
  valor,
  onMudar,
  placeholder = "Selecione...",
  opcaoVazia,
  desabilitado,
  className,
  tamanho = "normal",
  id,
  permitirLivre,
  acaoExtra,
}: ComboboxProps) {
  const [aberto, setAberto] = useState(false);
  const [filtro, setFiltro] = useState("");
  const [indiceAtivo, setIndiceAtivo] = useState(0);
  // Se a pessoa andou pela lista com as setas desde que ela abriu. Sem isso
  // (e sem nada digitado), o Enter não escolhe nada: ver `aoTeclar`.
  const [andouPelasSetas, setAndouPelasSetas] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listaRef = useRef<HTMLDivElement>(null);

  const rotuloSelecionado =
    opcoes.find((o) => o.valor === valor)?.rotulo ??
    (valor === ""
      ? opcaoVazia
      : permitirLivre && valor
        ? valor
        : undefined);

  const opcoesFiltradas = useMemo(() => {
    if (filtro.trim() === "") return opcoes;
    const alvo = normalizar(filtro);
    return opcoes.filter((o) => normalizar(o.rotulo).includes(alvo));
  }, [opcoes, filtro]);

  const mostrarOpcaoVazia = opcaoVazia !== undefined && filtro.trim() === "";

  // Ordem dos itens navegáveis pelo teclado: [opção vazia?] → opções → [ação
  // extra?]. Guardar isso em duas constantes evita repetir a aritmética de
  // deslocamento em cada lugar que precisa dela.
  const deslocamento = mostrarOpcaoVazia ? 1 : 0;
  const indiceAcaoExtra = acaoExtra ? deslocamento + opcoesFiltradas.length : -1;

  // Põe a lista no lugar ANTES de o navegador desenhar (layout effect: sem
  // piscar no canto da tela), e acompanha o campo enquanto ela está aberta:
  // rolar a janela, a tela ou qualquer caixa (o `capture` pega a rolagem de
  // todas) e mudar o tamanho da janela do programa. O filtro muda a altura da
  // lista, por isso ele também recalcula. E o fim de uma animação (a janela
  // abrindo, a tela entrando): durante ela a referência do `fixed` é a caixa
  // que se mexe, e a conta feita ali fica velha quando ela para.
  useLayoutEffect(() => {
    if (!aberto) return;
    function posicionar() {
      const campo = inputRef.current;
      const lista = listaRef.current;
      if (campo && lista) posicionarLista(campo, lista);
    }
    posicionar();
    window.addEventListener("scroll", posicionar, true);
    window.addEventListener("resize", posicionar);
    document.addEventListener("animationend", posicionar, true);
    return () => {
      window.removeEventListener("scroll", posicionar, true);
      window.removeEventListener("resize", posicionar);
      document.removeEventListener("animationend", posicionar, true);
    };
  }, [aberto, opcoesFiltradas.length, mostrarOpcaoVazia]);

  function abrir() {
    if (desabilitado) return;
    setFiltro("");
    setIndiceAtivo(0);
    setAndouPelasSetas(false);
    setAberto(true);
  }

  function selecionar(novoValor: string) {
    onMudar(novoValor);
    setFiltro("");
    setAberto(false);
  }

  function acionarExtra() {
    // Fecha a lista ANTES de chamar a ação: ela costuma abrir um modal, e
    // uma lista suspensa esquecida aberta por trás dele ficaria pendurada na
    // tela sem dono.
    setFiltro("");
    setAberto(false);

    // E TIRA O FOCO deste campo. Parece detalhe e não é — achado testando o
    // fluxo no app de verdade: o `Modal` devolve o foco pro elemento que o
    // abriu (é o que faz quem usa só teclado continuar de onde parou), e
    // esse elemento seria justo este input. Ao fechar o modal, o `onFocus`
    // daqui reabria a lista, e o campo voltava a mostrar o filtro VAZIO —
    // ou seja, logo depois de cadastrar um cliente o campo Cliente parecia
    // em branco, que é exatamente a impressão de "não funcionou" que o
    // cadastro rápido existe pra evitar.
    //
    // Sem foco aqui, o modal não tem pra onde devolver, e o campo fica
    // fechado mostrando o que foi escolhido. O preço é pequeno e conhecido:
    // quem cancelar o modal volta sem foco em campo nenhum, em vez de voltar
    // pra este. Uma tentativa anterior de resolver isso com uma "marca pra
    // ignorar o próximo foco" foi descartada por ser frágil — o clique que
    // sobra do próprio mousedown consumia a marca antes da hora, e o bug
    // voltava.
    inputRef.current?.blur();

    acaoExtra?.onAcionar();
  }

  function aoTeclar(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!aberto) {
      if (e.key === "ArrowDown" || e.key === "Enter") {
        e.preventDefault();
        abrir();
      }
      return;
    }
    const total = deslocamento + opcoesFiltradas.length + (acaoExtra ? 1 : 0);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAndouPelasSetas(true);
      setIndiceAtivo((i) => Math.min(i + 1, total - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setAndouPelasSetas(true);
      setIndiceAtivo((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      // Nada digitado e sem andar pelas setas: o Enter só fecha a lista e
      // mantém o valor (#1096). Antes ele escolhia a 1ª opção da lista
      // inteira, e quem passava pelos campos com Enter trocava o que já
      // estava escolhido ("Ford" virava "Fiat") sem perceber. O Enter do
      // balcão (`useEnterParaProximoCampo`) segue pro próximo campo.
      if (filtro.trim() === "" && !andouPelasSetas) {
        setAberto(false);
        return;
      }
      if (mostrarOpcaoVazia && indiceAtivo === 0) {
        selecionar("");
      } else if (acaoExtra && indiceAtivo === indiceAcaoExtra) {
        acionarExtra();
      } else {
        const opcao = opcoesFiltradas[indiceAtivo - deslocamento];
        if (opcao) {
          selecionar(opcao.valor);
        } else if (permitirLivre && filtro.trim()) {
          // Nenhuma opção da lista bate com o que foi digitado — usa o
          // próprio texto digitado como valor (ex: marca fora da lista).
          selecionar(filtro.trim());
        }
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setFiltro("");
      setAberto(false);
      inputRef.current?.blur();
    }
  }

  return (
    <div
      className={`relative ${className ?? ""}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          if (permitirLivre && filtro.trim()) {
            onMudar(filtro.trim());
          }
          setAberto(false);
          setFiltro("");
        }
      }}
    >
      <input
        ref={inputRef}
        id={id}
        type="text"
        disabled={desabilitado}
        value={aberto ? filtro : (rotuloSelecionado ?? "")}
        placeholder={rotuloSelecionado === undefined ? placeholder : undefined}
        onFocus={abrir}
        onClick={abrir}
        onChange={(e) => {
          setFiltro(e.target.value);
          setIndiceAtivo(0);
          if (!aberto) setAberto(true);
        }}
        onKeyDown={aoTeclar}
        role="combobox"
        aria-expanded={aberto}
        aria-autocomplete="list"
        autoComplete="off"
        // O mesmo campo do resto do formulário (a classe `sakura-campo`, com o
        // anel laranja no foco), em vez da caixa mais baixa de antes.
        className={tamanho === "filtro" ? "sakura-campo sakura-campo-filtro" : "sakura-campo"}
      />

      {aberto && (
        <div
          ref={listaRef}
          // A posição é posta direto no elemento (ver `posicionarLista`); a
          // marca é por onde a varredura de largura acha a lista.
          data-combobox-lista=""
          className="fixed z-20 overflow-y-auto rounded-lg border border-linha bg-janela py-1 shadow-xl"
        >
          {mostrarOpcaoVazia && (
            <button
              type="button"
              onMouseDown={(e) => {
                // Seleciona já no mousedown (que dispara antes de qualquer
                // blur) em vez de esperar o click — se a lista fechasse por
                // perda de foco entre um evento e outro, o botão sumia do
                // DOM antes do click chegar a disparar, e o clique "não
                // fazia nada". preventDefault() aqui também evita o
                // input piscar sem foco por uma fração de segundo.
                e.preventDefault();
                selecionar("");
              }}
              className={`block w-full px-3 py-1.5 text-left text-corpo text-texto-2 ${
                indiceAtivo === 0 ? "bg-acao/20 text-acao-clara" : "hover:bg-texto/5"
              }`}
            >
              {opcaoVazia}
            </button>
          )}
          {opcoesFiltradas.length === 0 ? (
            permitirLivre && filtro.trim() ? (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  selecionar(filtro.trim());
                }}
                className="block w-full px-3 py-1.5 text-left text-corpo text-acao-clara hover:bg-texto/5"
              >
                Usar "{filtro.trim()}"
              </button>
            ) : (
              <p className="px-3 py-1.5 text-corpo text-texto-2">Nenhum resultado encontrado</p>
            )
          ) : (
            opcoesFiltradas.map((opcao, indice) => {
              const indiceReal = indice + deslocamento;
              return (
                <button
                  type="button"
                  key={opcao.valor}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selecionar(opcao.valor);
                  }}
                  className={`block w-full px-3 py-1.5 text-left text-corpo text-texto/90 ${
                    indiceReal === indiceAtivo ? "bg-acao/20 text-acao-clara" : "hover:bg-texto/5"
                  }`}
                >
                  {opcao.rotulo}
                </button>
              );
            })
          )}

          {acaoExtra && (
            <button
              type="button"
              onMouseDown={(e) => {
                // Mesma razão do resto da lista: a seleção acontece no
                // mousedown, nunca num onClick separado — ver item 16 da
                // seção 6 do PROJETO_STATUS.md.
                e.preventDefault();
                acionarExtra();
              }}
              className={`block w-full border-t border-linha px-3 py-2 text-left text-corpo font-medium text-acao-clara ${
                indiceAtivo === indiceAcaoExtra ? "bg-acao/20" : "hover:bg-texto/5"
              }`}
            >
              {acaoExtra.rotulo}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
