import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Botao } from "@/components/Botao";
import { BotaoWhatsapp } from "@/components/BotaoWhatsapp";
import { ErroDeCarga } from "@/components/ErroDeCarga";
import { Explicacao } from "@/components/Explicacao";
import { Selo } from "@/components/Selo";
import { useAuth } from "@/contexts/AuthContext";
import { hojeLocal } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import {
  listarModelosWhatsapp,
  registrarMensagemAberta,
  textoDoModelo,
  ultimasMensagensPorReferencia,
} from "@/lib/modelosWhatsapp";
import { listarDonosDosVeiculos, listarOrdensParaRetornos, listarServicosComIntervalo } from "@/lib/retornos";
import {
  DIAS_DE_DESCANSO,
  MESES_SEM_VIR,
  detalheDaPessoa,
  montarClientesPraChamar,
  textoDoRestante,
  type PedidoVerClientes,
  type PessoaPraChamar,
} from "@/schemas/clientesPraChamar";
import {
  partesDoVeiculoNaMensagem,
  referenciaDoRetorno,
  type OrdemParaRetorno,
  type ServicoComIntervalo,
} from "@/schemas/retornos";
import { preencherModelo } from "@/schemas/whatsapp";
import type { Cliente } from "@/types/cliente";
import { temPermissao } from "@/types/operador";

/**
 * "Clientes pra chamar" (#1473): quem deve voltar e quem sumiu, no Início, com
 * o WhatsApp pronto. Fica fora da Central do dia de propósito: é oportunidade,
 * não pendência, e dentro dela a loja nunca veria "Tudo em dia".
 *
 * A regra mora em `schemas/clientesPraChamar.ts`. Nada é mandado sozinho: o
 * sistema registra que a conversa foi ABERTA; se a mensagem saiu, só quem
 * mandou sabe.
 */

const EXPLICACAO =
  "Quem já devia ter voltado, ou deve voltar nesta semana, pra refazer um serviço (o intervalo fica no cadastro de " +
  `Serviços), e quem não vem há mais de ${MESES_SEM_VIR} meses. Quem você chama sai daqui por pelo menos ${DIAS_DE_DESCANSO} dias. ` +
  "Cliente marcado como \"não avisar\" nunca aparece. Nada é enviado sozinho.";

interface DaLoja {
  lojaId: string;
  ordens: OrdemParaRetorno[];
  servicos: ServicoComIntervalo[];
  donos: Map<string, string>;
  modelos: Record<string, string>;
  avisosDeRetorno: Map<string, string>;
  chamadosDeSumido: Map<string, string>;
}

async function lerConversas(lojaId: string): Promise<Pick<DaLoja, "avisosDeRetorno" | "chamadosDeSumido">> {
  const [avisosDeRetorno, chamadosDeSumido] = await Promise.all([
    ultimasMensagensPorReferencia(lojaId, "retorno"),
    ultimasMensagensPorReferencia(lojaId, "cliente_sumido"),
  ]);
  return { avisosDeRetorno, chamadosDeSumido };
}

export function CartaoClientesPraChamar({
  clientes,
}: {
  /** Todos os clientes da empresa; o Início já os busca. Vazia pra quem não tem o módulo. */
  clientes: readonly Cliente[];
}) {
  const { operador, lojaAtual } = useAuth();
  const navigate = useNavigate();
  const podeClientes = temPermissao(operador, "clientes");
  const lojaId = lojaAtual?.id;
  const [guardado, setGuardado] = useState<DaLoja | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  // A loja de agora: o que termina depois de uma troca não mexe na tela da loja nova.
  const lojaIdRef = useRef(lojaId);
  useEffect(() => {
    lojaIdRef.current = lojaId;
  }, [lojaId]);
  const tituloRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!lojaId || !podeClientes) return;
    let valendo = true;
    setErro(null);
    Promise.all([
      listarOrdensParaRetornos(),
      listarServicosComIntervalo(),
      listarDonosDosVeiculos(),
      listarModelosWhatsapp(lojaId),
      lerConversas(lojaId),
    ])
      .then(([ordens, servicos, donos, modelos, conversas]) => {
        if (valendo) setGuardado({ lojaId, ordens, servicos, donos, modelos, ...conversas });
      })
      .catch((err) => {
        console.error("Erro ao carregar os clientes pra chamar:", err);
        if (valendo) setErro(mensagemDeErro(err));
      });
    return () => {
      valendo = false;
    };
  }, [lojaId, podeClientes, recarga]);

  const tentarDeNovo = () => setRecarga((n) => n + 1);

  // Trocou de loja: o que ficou guardado é da outra, e não aparece nem por um instante.
  const dados = guardado?.lojaId === lojaId ? guardado : null;
  const hoje = hojeLocal();
  const cartao = useMemo(
    () => (dados ? montarClientesPraChamar({ ...dados, clientes, hoje }) : null),
    [dados, clientes, hoje],
  );

  if (!podeClientes || !lojaAtual) return null;
  if (erro) return <ErroDeCarga mensagem={`Clientes pra chamar: ${erro}`} tentarDeNovo={tentarDeNovo} />;
  if (!dados || !cartao || cartao.pessoas.length === 0) return null;

  const loja = lojaAtual;
  const { modelos } = dados;

  function mensagem(pessoa: PessoaPraChamar<Cliente>): string {
    const comuns = { cliente: pessoa.cliente.nome, loja: loja.nome };
    return pessoa.motivo === "retorno"
      ? preencherModelo(textoDoModelo(modelos, "retorno"), {
          ...comuns,
          servico: pessoa.retorno.servico,
          ...partesDoVeiculoNaMensagem(pessoa.retorno),
        })
      : preencherModelo(textoDoModelo(modelos, "cliente_sumido"), {
          ...comuns,
          veiculo: pessoa.resumo.veiculo || "carro",
        });
  }

  async function registrar(pessoa: PessoaPraChamar<Cliente>) {
    const [chave, referencia] =
      pessoa.motivo === "retorno"
        ? (["retorno", referenciaDoRetorno(pessoa.retorno)] as const)
        : (["cliente_sumido", pessoa.cliente.id] as const);
    await registrarMensagemAberta(loja.id, chave, referencia, pessoa.cliente.telefone ?? null, operador?.id ?? null);
    try {
      // Lê de volta em vez de tirar a linha na hora: se o registro não gravou, a pessoa continua aqui.
      const conversas = await lerConversas(loja.id);
      setGuardado((atual) => (atual?.lojaId === loja.id ? { ...atual, ...conversas } : atual));
      // O botão some junto com a linha: o foco vai pro título, não pro começo da página.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) tituloRef.current?.focus();
      });
    } catch (err) {
      // Sem saber quem já foi chamado, a lista não fica na tela: chamaria duas vezes.
      console.error("Erro ao recarregar os clientes chamados:", err);
      if (lojaIdRef.current === loja.id) setErro(mensagemDeErro(err));
    }
  }

  const ver = (verClientes: PedidoVerClientes["verClientes"]) =>
    navigate("/clientes", { state: { verClientes } satisfies PedidoVerClientes });
  const restante = textoDoRestante(cartao);

  return (
    <section className="sakura-card min-w-0" aria-labelledby="clientes-pra-chamar-titulo">
      <header className="flex items-center gap-2 border-b border-linha px-5 py-3">
        <h2
          id="clientes-pra-chamar-titulo"
          ref={tituloRef}
          tabIndex={-1}
          className="font-titulo text-corpo font-semibold text-texto"
        >
          Clientes pra chamar
        </h2>
        <Explicacao titulo="Clientes pra chamar" texto={EXPLICACAO} />
      </header>
      <ul>
        {cartao.pessoas.map((pessoa) => {
          const detalhe = detalheDaPessoa(pessoa);
          return (
            <li
              key={pessoa.cliente.id}
              className="flex min-h-14 items-center gap-3 border-b border-linha px-5 py-2 last:border-b-0"
            >
              <span className="w-[6.75rem] shrink-0">
                {pessoa.motivo === "retorno" ? (
                  <Selo tipo="atencao" palavra="Retorno" />
                ) : (
                  <Selo tipo="neutro" palavra="Sumiu" />
                )}
              </span>
              <div className="min-w-0 flex-1" title={`${pessoa.cliente.nome} — ${detalhe}`}>
                <p className="truncate text-corpo font-semibold text-texto">{pessoa.cliente.nome}</p>
                <p className="truncate text-rotulo text-texto-2">{detalhe}</p>
              </div>
              <div className="shrink-0 text-right">
                <BotaoWhatsapp
                  telefone={pessoa.cliente.telefone}
                  texto={mensagem(pessoa)}
                  rotulo="Chamar"
                  titulo={`Abrir a conversa no WhatsApp com a mensagem pronta pra ${pessoa.cliente.nome}`}
                  aoAbrir={() => void registrar(pessoa)}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <footer className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-linha px-5 py-3">
        <p className="min-w-0 text-rotulo text-texto-2">{restante}</p>
        <div className="flex flex-wrap gap-2">
          {cartao.temRetorno && (
            <Botao tamanho="pequeno" onClick={() => ver("retornos")}>
              Ver os retornos
            </Botao>
          )}
          {cartao.temSumido && (
            <Botao tamanho="pequeno" onClick={() => ver("sumiram")}>
              Ver quem sumiu
            </Botao>
          )}
        </div>
      </footer>
    </section>
  );
}
