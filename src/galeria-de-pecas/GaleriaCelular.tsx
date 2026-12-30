import { CirclePlus, ClipboardList, House, Layers, Wrench } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, Route, Routes, useParams } from "react-router-dom";
import { Botao } from "@/components/Botao";
import { Variacao } from "@/components/Valor";
import { Casca } from "@/celular/Casca";
import type { Lugar } from "@/celular/lugares";
import { useNavegar } from "@/celular/navegacao";
import {
  CartaoNumeroMovel,
  ChipsMoveis,
  Esqueleto,
  Folha,
  GradeDeNumeros,
  PlacaGrande,
  SeloMovel,
  Tela,
  type AvisoDaFaixa,
  type AvisoDoTopo,
} from "@/celular/pecas";
import { definirTema, useTema } from "@/lib/tema";
import { formatarMoeda } from "@/schemas/dinheiro";

/**
 * A mostra das peças do celular (#1331), dentro da casca de verdade e em telas
 * parecidas com as da onda 2. Abre em `pecas.html?celular`, numa janela de 360
 * ou 412 px. Quem mede é o `conferir-celular.mjs`. Os dados são inventados.
 */
const LUGARES: Lugar[] = [
  { rota: "/", rotulo: "Início", titulo: "Início", icone: House },
  { rota: "/os", rotulo: "OS", titulo: "Ordens de Serviço", icone: ClipboardList },
  { rota: "/detalhe", rotulo: "Detalhe", titulo: "OS 148", icone: Wrench },
  { rota: "/pecas", rotulo: "Peças", titulo: "As outras peças", icone: Layers },
];

const AVISOS: AvisoDaFaixa[] = [
  { id: "preco", tipo: "atencao", palavra: "2 sem preço", texto: "2 OS têm item sem preço e não faturam.", acao: { rotulo: "Ver as 2", aoTocar: () => {} } },
  { id: "entrega", tipo: "info", palavra: "3 pra entregar", texto: "3 carros prontos esperam o cliente." },
];

const ORDENS = [
  { numero: 148, placa: "RTA-4B71", carro: "Onix 2021", cliente: "Ricardo Menezes", tipo: "info", palavra: "Em andamento" },
  { numero: 147, placa: "SBK3C19", carro: "Corolla 2018", cliente: "Eduardo Salles", tipo: "atencao", palavra: "Falta preço · não fatura" },
  { numero: 146, placa: "FQX-2A88", carro: "Strada 2023", cliente: "Transportadora Exemplo do Interior Ltda", tipo: "ok", palavra: "Pronto pra entregar" },
  { numero: 145, placa: "GHT1D05", carro: "HB20 2020", cliente: "Marina Prado", tipo: "neutro", palavra: "Orçamento" },
  { numero: 144, placa: "EKL-9F12", carro: "Hilux 2019", cliente: "Paulo Teixeira", tipo: "perigo", palavra: "Cancelada" },
] as const;

function Inicio() {
  const [folha, setFolha] = useState<"ganho" | null>(null);
  return (
    <Tela titulo="Início" avisos={AVISOS} acao={{ rotulo: "Receber carro pela placa", icone: <CirclePlus /> }}>
      <GradeDeNumeros>
        <CartaoNumeroMovel
          titulo="Ganho do mês"
          valor={-3344}
          variacao={<Variacao percentual={-22} subirEBom comparadoCom="o mesmo período do mês passado" />}
          aoTocar={() => setFolha("ganho")}
        />
        <CartaoNumeroMovel titulo="Recebido no mês" valor={1284815.4} aoTocar={() => setFolha("ganho")} />
        <CartaoNumeroMovel titulo="OS abertas" valor={17} formato="contagem" />
        <CartaoNumeroMovel titulo="Custos do mês" valor={0} semAcesso="Sem acesso a Contas a Pagar" />
      </GradeDeNumeros>
      {folha && (
        <Folha titulo="Ganho do mês" descricao="O recebido menos os custos do mês." aoFechar={() => setFolha(null)}>
          <p className="text-corpo text-texto-2">A folha sem botão: só explica, e fecha no X, no fundo ou no voltar.</p>
        </Folha>
      )}
    </Tela>
  );
}

function Lista() {
  const { irPara } = useNavegar();
  const [filtro, setFiltro] = useState("andamento");
  return (
    <Tela titulo="Ordens de Serviço" acao={{ rotulo: "Nova OS", icone: <CirclePlus /> }}>
      <ChipsMoveis
        rotulo="Quais OS mostrar"
        valor={filtro}
        aoEscolher={setFiltro}
        opcoes={[
          { valor: "andamento", nome: "Em andamento (5)" },
          { valor: "prontas", nome: "Prontas (3)" },
          { valor: "orcamentos", nome: "Orçamentos (12)" },
          { valor: "finalizadas", nome: "Finalizadas (31)" },
        ]}
      />
      {ORDENS.map((os) => (
        <Link
          key={os.numero}
          to={`/os/${os.numero}`}
          onClick={(e) => {
            e.preventDefault();
            irPara(`/os/${os.numero}`, e.currentTarget);
          }}
          data-cartao
          className="sakura-card block space-y-2 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <PlacaGrande placa={os.placa} viaja={String(os.numero)} />
            <SeloMovel tipo={os.tipo} palavra={os.palavra} />
          </div>
          <p className="break-words text-corpo font-semibold text-texto">{os.carro}</p>
          <p className="break-words text-corpo text-texto-2">
            OS {os.numero} · {os.cliente}
          </p>
        </Link>
      ))}
    </Tela>
  );
}

const ITENS = ["Pastilha de freio dianteira", "Disco de freio", "Óleo 5W30", "Filtro de óleo", "Alinhamento", "Balanceamento", "Mão de obra"];

/** Com o número no endereço, veio da lista: a placa viajou do cartão pra cá. */
function Detalhe() {
  const { numero } = useParams();
  const os = ORDENS.find((o) => String(o.numero) === numero) ?? ORDENS[0];
  const { voltar } = useNavegar();
  const [pronto, setPronto] = useState(false);
  const [pondo, setPondo] = useState(false);
  const [aviso, setAviso] = useState<AvisoDoTopo | null>(null);
  return (
    <Tela
      titulo={`OS ${os.numero}`}
      aviso={aviso}
      acao={{ rotulo: "Pôr peça", icone: <CirclePlus />, aoTocar: () => setPondo(true) }}
      outra={{ rotulo: "Serviço pronto", aoTocar: () => setPronto(true) }}
    >
      <div data-cartao className="sakura-card space-y-2 p-4">
        <PlacaGrande placa={os.placa} viaja={String(os.numero)} />
        <SeloMovel tipo={pronto ? "ok" : os.tipo} palavra={pronto ? "Pronto pra entregar" : os.palavra} />
        <p className="text-corpo text-texto-2">
          {os.carro} · {os.cliente} · 48.210 km
        </p>
        {numero && (
          <Botao tamanho="grande" onClick={() => voltar("/os")}>
            Voltar pra lista
          </Botao>
        )}
      </div>
      {ITENS.map((item, i) => (
        <div key={item} data-cartao className="sakura-card flex items-center justify-between gap-3 p-4 text-corpo">
          <span className="min-w-0 break-words text-texto">{item}</span>
          <span className="shrink-0 font-semibold tabular-nums text-texto">{formatarMoeda(80 + i * 35)}</span>
        </div>
      ))}
      {pondo && (
        <Folha
          titulo="Pôr peça na OS"
          descricao={`${os.placa} · ${os.carro}`}
          acao={{ rotulo: "Pôr na OS", formulario: "por-peca", grava: false }}
          outra={{ rotulo: "Cancelar", aoTocar: () => setPondo(false) }}
          aoFechar={() => setPondo(false)}
        >
          <form
            id="por-peca"
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setPondo(false);
              setAviso({ texto: `Pastilha de freio posta na OS ${os.numero}`, aoDesfazer: () => setAviso(null), aoFechar: () => setAviso(null) });
            }}
          >
            <label className="sakura-rotulo">
              Peça
              <input className="sakura-campo" defaultValue="Pastilha de freio dianteira" />
            </label>
            <label className="sakura-rotulo">
              Quantidade
              <input className="sakura-campo" inputMode="numeric" defaultValue="1" />
            </label>
          </form>
        </Folha>
      )}
    </Tela>
  );
}

function OutrasPecas() {
  return (
    <Tela titulo="As outras peças">
      <h2 className="text-subtitulo font-semibold text-texto">Selos</h2>
      <div className="flex flex-wrap gap-2">
        <SeloMovel tipo="info" palavra="Em andamento" />
        <SeloMovel tipo="atencao" palavra="Falta preço · não fatura" />
        <SeloMovel tipo="ok" palavra="Pronto pra entregar" />
        <SeloMovel tipo="perigo" palavra="Não salvou" />
        <SeloMovel tipo="neutro" palavra="Esperando o cliente responder o orçamento enviado" />
      </div>
      <h2 className="text-subtitulo font-semibold text-texto">Carregando</h2>
      <Esqueleto quantos={2} />
    </Tela>
  );
}

/** Fica no lugar da "Sua conta": o tema e o tamanho do texto da mostra. */
function Aparencia({ maior, aoMudar }: { maior: boolean; aoMudar: (maior: boolean) => void }) {
  const tema = useTema();
  return (
    <Tela titulo="Aparência da mostra">
      <ChipsMoveis
        rotulo="Tamanho do texto"
        valor={maior ? "maior" : "normal"}
        aoEscolher={(t) => aoMudar(t === "maior")}
        opcoes={[
          { valor: "normal", nome: "Texto normal" },
          { valor: "maior", nome: "Texto maior" },
        ]}
      />
      <Botao tamanho="grande" onClick={() => definirTema(tema === "claro" ? "escuro" : "claro")}>
        {tema === "claro" ? "Ver no tema escuro" : "Ver no tema claro"}
      </Botao>
    </Tela>
  );
}

/** O "Maior" da mostra. O tamanho de verdade é da #1340; as peças crescem com a letra da página. */
const MAIOR = "125%";

export function GaleriaCelular() {
  const [maior, setMaior] = useState(false);
  function mudarTexto(novo: boolean) {
    document.documentElement.style.fontSize = novo ? MAIOR : "";
    setMaior(novo);
  }
  return (
    <Casca loja="Auto Center Modelo" lugares={LUGARES}>
      <Routes>
        <Route path="/" element={<Inicio />} />
        <Route path="/os" element={<Lista />} />
        <Route path="/os/:numero" element={<Detalhe />} />
        <Route path="/detalhe" element={<Detalhe />} />
        <Route path="/pecas" element={<OutrasPecas />} />
        <Route path="/conta" element={<Aparencia maior={maior} aoMudar={mudarTexto} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Casca>
  );
}
