import { CloudOff, Hourglass, WifiOff, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Botao } from "@/components/Botao";
import { Logo } from "@/components/Logo";
import { TEMPO_LIMITE_CONEXAO_MS } from "@/lib/conexao";
import { TelaDeEntrada } from "@/pages/login/TelaDeEntrada";
import { descobrirCausa, TEMPO_DA_CONFERENCIA_MS, type Causa } from "./causa";

const EXPLICACAO: Record<Causa, { icone: LucideIcon; titulo: string; texto: string }> = {
  sem_internet: {
    icone: WifiOff,
    titulo: "Sem internet neste celular",
    texto: "Confira o wi-fi ou os dados móveis. Se a rede do celular voltar, o app tenta de novo sozinho.",
  },
  oficina: {
    icone: CloudOff,
    titulo: "A oficina não respondeu",
    texto:
      "A internet deste celular está funcionando. O sistema da oficina pode estar fora do ar, ou o endereço pode estar errado.",
  },
  demorou: {
    icone: Hourglass,
    titulo: "Está demorando mais que o normal",
    texto: "A internet e a oficina respondem, mas o app ainda não terminou de abrir.",
  },
};

/** O carregamento desistiu, mas agora tudo responde. */
const NAO_ABRIU = {
  icone: CloudOff,
  titulo: "O app não conseguiu abrir",
  texto: "A internet e a oficina estão respondendo agora. Tente de novo.",
};

/** Sem rede nenhuma não há o que esperar; o instante é pro toque em "Tentar de novo" aparecer. */
const ESPERA_SEM_REDE_MS = 600;

/**
 * A abertura do app. Fica na tela só enquanto quem chama está carregando: não
 * tem tempo mínimo, então com rede boa ela some na hora. Passados 10 s, diz a
 * causa provável e dá as saídas, em vez de ficar presa em "Conectando".
 *
 * O carregamento continua por trás: se ele terminar, quem chama tira esta tela.
 * Se ele desistir antes (modo avião, servidor recusando), `falhou` traz a causa
 * na hora, sem esperar os 10 s.
 * `aoDesligar` apaga a ligação com a oficina, então quem chama confirma antes.
 */
export function Abertura({
  falhou = false,
  aoTentar,
  aoDigitarEndereco,
  aoDesligar,
}: {
  falhou?: boolean;
  aoTentar: () => void;
  aoDigitarEndereco?: () => void;
  aoDesligar?: () => void;
}) {
  const [causa, setCausa] = useState<Causa | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const aoTentarRef = useRef(aoTentar);
  useEffect(() => {
    aoTentarRef.current = aoTentar;
  });

  const tentar = useCallback(() => {
    setCausa(null);
    setTentativa((n) => n + 1);
    aoTentarRef.current();
  }, []);

  useEffect(() => {
    let vivo = true;
    let semRede: ReturnType<typeof setTimeout> | undefined;
    let conferencia: Promise<Causa> | undefined;
    let redeMudou = false;
    const mostrar = (nova: Causa) => {
      if (vivo) setCausa(nova);
    };
    const aoCair = () => {
      clearTimeout(semRede);
      semRede = setTimeout(() => {
        if (navigator.onLine === false) mostrar("sem_internet");
      }, ESPERA_SEM_REDE_MS);
    };
    const aoMudar = () => {
      redeMudou = true;
      if (navigator.onLine === false) aoCair();
    };
    if (falhou) {
      void descobrirCausa().then(mostrar);
      return () => {
        vivo = false;
      };
    }
    if (navigator.onLine === false) aoCair();
    // A conferência começa antes, pra a causa já estar pronta quando der os 10 s.
    const conferir = setTimeout(() => {
      redeMudou = false;
      conferencia = descobrirCausa();
    }, TEMPO_LIMITE_CONEXAO_MS - TEMPO_DA_CONFERENCIA_MS - 500);
    const limite = setTimeout(() => {
      // A rede mudou depois da pergunta: a resposta guardada já não vale.
      void (conferencia && !redeMudou ? conferencia : descobrirCausa()).then(mostrar);
    }, TEMPO_LIMITE_CONEXAO_MS);
    window.addEventListener("offline", aoMudar);
    window.addEventListener("online", aoMudar);
    return () => {
      vivo = false;
      clearTimeout(semRede);
      clearTimeout(conferir);
      clearTimeout(limite);
      window.removeEventListener("offline", aoMudar);
      window.removeEventListener("online", aoMudar);
    };
  }, [tentativa, falhou]);

  useEffect(() => {
    if (causa !== "sem_internet") return;
    window.addEventListener("online", tentar);
    return () => window.removeEventListener("online", tentar);
  }, [causa, tentar]);

  if (!causa) {
    return (
      <TelaDeEntrada>
        <div role="status" data-abertura>
          <Logo tamanho={112} />
          <p className="mt-6 text-center text-corpo text-texto-2">Abrindo...</p>
        </div>
      </TelaDeEntrada>
    );
  }

  const { icone: Icone, titulo, texto } = falhou && causa === "demorou" ? NAO_ABRIU : EXPLICACAO[causa];
  return (
    <TelaDeEntrada>
      <div className="sakura-vidro w-full max-w-[26rem] p-6 text-center">
        <Icone aria-hidden="true" className="mx-auto mb-4 size-10 text-texto-2" />
        <div role="alert">
          <h1 className="font-titulo text-botao-grande font-semibold text-texto">{titulo}</h1>
          <p className="mt-2 text-corpo text-texto-2">{texto}</p>
        </div>
        <Botao variante="principal" tamanho="grande" onClick={tentar} className="mt-6 w-full">
          Tentar de novo
        </Botao>
        {aoDigitarEndereco && (
          <Botao tamanho="grande" onClick={aoDigitarEndereco} className="mt-2 w-full">
            Digitar o endereço
          </Botao>
        )}
        {aoDesligar && (
          <Botao variante="fantasma" tamanho="grande" onClick={aoDesligar} className="mt-2 w-full">
            Desligar este celular
          </Botao>
        )}
      </div>
    </TelaDeEntrada>
  );
}
