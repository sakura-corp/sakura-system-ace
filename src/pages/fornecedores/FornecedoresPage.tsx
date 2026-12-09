import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Abas } from "@/components/Abas";
import { Botao } from "@/components/Botao";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { useAuth } from "@/contexts/AuthContext";
import { useCargaMaisNova } from "@/hooks/useCargaMaisNova";
import { listarContasPagarPendentes } from "@/lib/contasPagar";
import { hojeLocal } from "@/lib/datas";
import { listarDepositos } from "@/lib/depositos";
import { mensagemDeErro } from "@/lib/errors";
import { listarFornecedores } from "@/lib/fornecedores";
import { listarPecasJanela } from "@/lib/pecas";
import { listarPedidos } from "@/lib/pedidosCompra";
import { temPermissao } from "@/types/operador";
import type { ContaPagar } from "@/types/contaPagar";
import type { Deposito } from "@/types/deposito";
import type { Fornecedor } from "@/types/fornecedor";
import type { PedidoCompra } from "@/types/pedidoCompra";
import type { PecaJanela } from "@/types/peca";
import { AvisoDeAtencao, AvisoDeErro } from "@/components/Aviso";
import { FornecedoresSection } from "./FornecedoresSection";
import { PerfilDoFornecedor } from "./PerfilDoFornecedor";
import { PedidosCompraSection } from "./PedidosCompraSection";

type Aba = "cadastro" | "pedidos";

export function FornecedoresPage() {
  const { lojaAtual, operador } = useAuth();
  // A Sugestão de compra mora no Estoque (#1104) e lê saldo e saídas de lá: só
  // quem tem Estoque vê o link pra ela (a página já exige Fornecedores pela rota).
  const podeSugestao = temPermissao(operador, "estoque");
  const navigate = useNavigate();
  // As contas a pagar do perfil ("quanto a loja deve"): só as pendentes, filtradas no banco
  // (#1229). Sem o módulo, nem são buscadas.
  const podeContas = temPermissao(operador, "contas_pagar");
  // Quem manda pra cá já numa aba: a tela Comprar ("Cotar em Fornecedores", aba
  // "pedidos") e a Central do dia (aba "sugestao", que agora é a tela Comprar).
  const abaPedida = (useLocation().state as { aba?: string } | null)?.aba;
  const [aba, setAba] = useState<Aba>(abaPedida === "pedidos" ? "pedidos" : "cadastro");
  const irParaASugestao = abaPedida === "sugestao" && podeSugestao;
  useEffect(() => {
    if (irParaASugestao) navigate("/estoque", { replace: true, state: { vista: "comprar" } });
  }, [irParaASugestao, navigate]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [pecas, setPecas] = useState<PecaJanela[]>([]);
  const [pedidos, setPedidos] = useState<PedidoCompra[]>([]);
  const [depositos, setDepositos] = useState<Deposito[]>([]);
  // null: a busca das contas falhou (o resto da página segue; o perfil avisa).
  const [contas, setContas] = useState<ContaPagar[] | null>([]);
  // O fornecedor aberto no perfil, pelo id: depois de recarregar, o perfil pega o dado novo.
  const [perfilAberto, setPerfilAberto] = useState<string | null>(null);
  // A busca da lista fica aqui: voltar do perfil mantém o que foi digitado.
  const [buscaDaLista, setBuscaDaLista] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  // `semPiscar`: recarrega sem trocar a tela por "Carregando..." (a lista e o
  // perfil continuam na tela enquanto os dados novos chegam).
  // #927: só a carga mais nova mexe na tela (trocar de loja com a anterior ainda buscando).
  const { comecar, dadosSaoDaLoja } = useCargaMaisNova(lojaAtual?.id);

  async function carregar(semPiscar = false) {
    // Um carregar guardado de antes da troca de loja nem começa.
    const carga = comecar(lojaAtual?.id);
    if (!carga) {
      if (!lojaAtual) setCarregando(false);
      return;
    }
    if (!semPiscar) setCarregando(true);
    setErro(null);
    try {
      const [fornecedoresCarregados, pecasCarregadas, pedidosCarregados, depositosCarregados, contasCarregadas] =
        await Promise.all([
          listarFornecedores(),
          listarPecasJanela(),
          listarPedidos(carga.lojaId),
          listarDepositos(carga.lojaId),
          podeContas
            ? listarContasPagarPendentes(carga.lojaId).catch((err: unknown) => {
                console.error("Erro ao carregar as contas a pagar do perfil:", err);
                return null;
              })
            : Promise.resolve([] as ContaPagar[]),
        ]);
      if (!carga.aindaEhAtual()) return;
      setFornecedores(fornecedoresCarregados);
      setPecas(pecasCarregadas);
      setPedidos(pedidosCarregados);
      setDepositos(depositosCarregados);
      setContas(contasCarregadas);
      carga.gravou();
    } catch (err) {
      console.error("Erro ao carregar fornecedores:", err);
      if (!carga.aindaEhAtual()) return;
      setErro(mensagemDeErro(err));
    } finally {
      if (carga.aindaEhAtual()) setCarregando(false);
    }
  }

  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lojaAtual?.id]);

  // Carga da loja nova com erro: pedidos e depósitos da anterior não aparecem
  // (fornecedores e peças são globais, não dependem da loja).
  const pedidosNaTela = dadosSaoDaLoja ? pedidos : [];
  const depositosNaTela = dadosSaoDaLoja ? depositos : [];
  const contasNaTela = dadosSaoDaLoja ? contas : [];
  const contasFalharam = podeContas && contasNaTela === null;
  const fornecedorDoPerfil = perfilAberto ? fornecedores.find((f) => f.id === perfilAberto) : undefined;

  // O perfil aberto toma o lugar das abas (o cabeçalho dele é o da ficha).
  // Carga da loja nova com erro: o perfil não abre (diria "nada em aberto" sem saber).
  if (fornecedorDoPerfil && !carregando && aba === "cadastro" && dadosSaoDaLoja) {
    return (
      <div className="space-y-6">
        {erro && <AvisoDeErro>{erro}</AvisoDeErro>}
        {contasFalharam && (
          <AvisoDeAtencao>
            Não deu pra carregar as contas a pagar, então o quanto a loja deve não aparece. Tente abrir de novo.
          </AvisoDeAtencao>
        )}
        <PerfilDoFornecedor
          fornecedor={fornecedorDoPerfil}
          fornecedores={fornecedores}
          pedidos={pedidosNaTela}
          contas={podeContas && contasNaTela !== null ? contasNaTela : null}
          hoje={hojeLocal()}
          onVoltar={() => setPerfilAberto(null)}
          onRecarregar={() => carregar(true)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center gap-3">
        <BotaoVoltar />
        <div>
          <h1 className="font-titulo text-titulo font-bold text-texto">Fornecedores</h1>
          <p className="text-corpo text-texto-2">
            Cadastro de fornecedores e pedidos de compra
          </p>
        </div>
      </header>

      {erro && <AvisoDeErro>{erro}</AvisoDeErro>}

      <Abas
        rotulo="Partes dos fornecedores"
        className="flex-wrap"
        ativa={aba}
        aoEscolher={setAba}
        abas={[
          { valor: "cadastro", nome: "Cadastro" },
          { valor: "pedidos", nome: "Pedidos de compra" },
        ]}
      />
      {podeSugestao && (
        <p className="text-corpo text-texto-2">
          A sugestão de compra está no Estoque.{" "}
          <Botao
            variante="fantasma"
            tamanho="pequeno"
            onClick={() => navigate("/estoque", { state: { vista: "comprar" } })}
          >
            Abrir a sugestão de compra
          </Botao>
        </p>
      )}

      {carregando ? (
        <p className="text-corpo text-texto-2">Carregando...</p>
      ) : aba === "cadastro" ? (
        <FornecedoresSection
          fornecedores={fornecedores}
          aoAbrir={(f) => setPerfilAberto(f.id)}
          busca={buscaDaLista}
          aoBuscar={setBuscaDaLista}
          onRecarregar={() => carregar(true)}
        />
      ) : !lojaAtual ? (
        <AvisoDeAtencao>
          Seu usuário não tem loja atribuída. Fale com o administrador.
        </AvisoDeAtencao>
      ) : (
        <PedidosCompraSection
          pedidos={pedidosNaTela}
          fornecedores={fornecedores}
          pecas={pecas}
          depositos={depositosNaTela}
          lojaId={lojaAtual.id}
          operadorId={operador?.id ?? null}
          onRecarregar={() => carregar()}
        />
      )}
    </div>
  );
}
