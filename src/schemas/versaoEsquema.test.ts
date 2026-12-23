import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MIGRATIONS_QUE_ESPERAM_OS_COMPUTADORES,
  PRIMEIRA_VERSAO_REGISTRADA,
  VERSAO_ESQUEMA_ESPERADA,
  numeroDaMigration,
  situacaoDoEsquema,
} from "./versaoEsquema";

describe("VERSAO_ESQUEMA_ESPERADA", () => {
  // A trava que faz o aviso valer alguma coisa. Se a constante ficar pra trás,
  // o app diz "está tudo em dia" contra um banco que não recebeu a migration
  // nova — ou seja, o item inteiro deixa de funcionar justo no dia em que
  // precisaria. Isso tem que ser um `npm test` vermelho, não uma surpresa na
  // loja.
  it("é a maior migration da pasta", () => {
    const maior = readdirSync("supabase/migrations")
      .filter((nome) => nome.endsWith(".sql"))
      .map((nome) => Number(nome.slice(0, 4)))
      .reduce((a, b) => Math.max(a, b), 0);

    expect(
      VERSAO_ESQUEMA_ESPERADA,
      "Criou migration nova? Suba VERSAO_ESQUEMA_ESPERADA em src/schemas/versaoEsquema.ts",
    ).toBe(maior);
  });
});

describe("MIGRATIONS_QUE_ESPERAM_OS_COMPUTADORES", () => {
  // Se uma migration nova declarar a espera e ficar fora da lista, a faixa
  // amarela volta a aparecer nas lojas por dias (#757). Se a lista tiver uma
  // que não declara, a faixa some justo quando falta migration de verdade.
  it("é exatamente as migrations que declaram versao-minima-do-programa", () => {
    const declaradas: Record<number, string> = {};
    for (const nome of readdirSync("supabase/migrations").filter((n) => n.endsWith(".sql"))) {
      const casou = /^--\s*versao-minima-do-programa:\s*(\S+)\s*$/m.exec(
        readFileSync(`supabase/migrations/${nome}`, "utf8"),
      );
      if (casou) declaradas[Number(nome.slice(0, 4))] = casou[1];
    }

    expect(
      MIGRATIONS_QUE_ESPERAM_OS_COMPUTADORES,
      "Migration nova com versao-minima-do-programa? Acrescente em src/schemas/versaoEsquema.ts",
    ).toEqual(declaradas);
  });

  // Parecer da dona de 14/12/2026 (#1303): a 0101 declarava a 0.9.62, que já
  // tinha saído SEM a tela de liberar; aplicada, pararia o balcão. A tela vai
  // numa versão acima da 0.9.65 (a última publicada em 14/12).
  // Redesenho compatível: as finas moram na coluna `permissoes_finas`, que o
  // programa velho não enxerga — a 0105 aplica sem esperar computador nenhum.
  it("a 0105 (permissões finas) não espera os computadores", () => {
    expect(MIGRATIONS_QUE_ESPERAM_OS_COMPUTADORES[105]).toBeUndefined();
    // Banco ainda na 0104 é atraso de verdade (a faixa avisa), não espera.
    const situacao = situacaoDoEsquema(104, 105);
    expect(situacao.estado).toBe("banco_atrasado");
    expect(situacao.faltando).toEqual(["0105"]);
  });

  // Sem a 0106 no banco, o programa que chama `faturar_ordem` não fatura: a
  // faixa TEM que avisar. Ela só acrescenta uma função, então não espera versão.
  it("a 0106 (faturar numa transação só) não espera os computadores", () => {
    expect(MIGRATIONS_QUE_ESPERAM_OS_COMPUTADORES[106]).toBeUndefined();
    const situacao = situacaoDoEsquema(105, 106);
    expect(situacao.estado).toBe("banco_atrasado");
    expect(situacao.faltando).toEqual(["0106"]);
  });

  // #1323: sem a 0107 a OS nova com desconto não grava (faltam as colunas), então
  // a faixa avisa; a 0108 recusa o desconto da versão antiga, então espera.
  it("a 0107 (motivo do desconto) não espera os computadores, e a 0108 espera", () => {
    expect(situacaoDoEsquema(106, 108).estado).toBe("banco_atrasado");
    expect(situacaoDoEsquema(107, 108).estado).toBe("esperando_computadores");
  });

  it("a 0101 (trava das conferências) espera uma versão acima da 0.9.65", () => {
    const partes = (v: string) => v.split(".").map(Number);
    const [a, b, c] = partes(MIGRATIONS_QUE_ESPERAM_OS_COMPUTADORES[101]);
    expect(a * 1_000_000 + b * 1_000 + c).toBeGreaterThan(0 * 1_000_000 + 9 * 1_000 + 65);
  });
});

describe("situacaoDoEsquema", () => {
  it("não mostra nada quando não deu pra perguntar", () => {
    expect(situacaoDoEsquema(null).estado).toBe("desconhecido");
    expect(situacaoDoEsquema(null).faltando).toEqual([]);
  });

  it("fica quieto quando os dois números batem", () => {
    expect(situacaoDoEsquema(60, 60).estado).toBe("em_dia");
  });

  it("lista o que falta rodar quando o banco está atrás", () => {
    const situacao = situacaoDoEsquema(57, 60);

    expect(situacao.estado).toBe("banco_atrasado");
    expect(situacao.faltando).toEqual(["0058", "0059", "0060"]);
  });

  it("não lista o mundo inteiro quando o banco é anterior à tabela", () => {
    // Banco sem `schema_versao` responde 0. Ele rodou as 54 primeiras (senão
    // o app nem abriria), então listar "0001 a 0057" seria assustar sem
    // informar — o que se sabe é que falta da 0055 pra frente.
    const situacao = situacaoDoEsquema(0, 57);

    expect(situacao.faltando).toEqual(["0055", "0056", "0057"]);
    expect(situacao.faltando[0]).toBe(numeroDaMigration(PRIMEIRA_VERSAO_REGISTRADA));
  });

  it("avisa o contrário quando o banco está na frente", () => {
    // Acontece quando ela roda a migration nova antes do auto-update chegar
    // naquele computador — a ordem CERTA, aliás. Não é erro, é "atualize o
    // programa".
    const situacao = situacaoDoEsquema(61, 60);

    expect(situacao.estado).toBe("app_atrasado");
    expect(situacao.faltando).toEqual([]);
  });

  describe("migration que espera os computadores de propósito (#757)", () => {
    const esperam = { 62: "0.9.43", 69: "0.9.54" };

    it("não é banco atrasado quando só falta ela", () => {
      const situacao = situacaoDoEsquema(68, 69, esperam);

      expect(situacao.estado).toBe("esperando_computadores");
      expect(situacao.faltando).toEqual(["0069"]);
      expect(situacao.versaoMinimaDosComputadores).toBe("0.9.54");
    });

    it("continua banco atrasado, listando todas, quando falta outra junto", () => {
      const situacao = situacaoDoEsquema(67, 69, esperam);

      expect(situacao.estado).toBe("banco_atrasado");
      expect(situacao.faltando).toEqual(["0068", "0069"]);
    });

    it("guarda a maior versão quando faltam duas que esperam", () => {
      const situacao = situacaoDoEsquema(61, 62, { 61: "0.9.40", 62: "0.9.43" });

      expect(situacao.estado).toBe("esperando_computadores");
      expect(situacao.versaoMinimaDosComputadores).toBe("0.9.43");
    });
  });
});
