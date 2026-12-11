import { describe, expect, it, vi } from "vitest";
import { dreDeExemplo, linha } from "@/testes/dreDeExemplo";

// montarHtmlDre usa do contrato `rotuloDoMes`, as frases (do mês, da taxa e das
// devoluções) e o resto real: o mock devolve o módulo inteiro. Se a
// `rotuloDoMes` real ainda não existe, usa-se uma de teste (o resto fica real).
vi.mock("@/schemas/dre", async (original) => {
  const real = await original<typeof import("@/schemas/dre")>();
  const ok = (() => {
    try {
      real.rotuloDoMes("2026-11");
      return true;
    } catch {
      return false;
    }
  })();
  return ok ? real : { ...real, rotuloDoMes: (m: string) => `m${m}` };
});

const { montarHtmlDre } = await import("./dreDocumento");

const base = { nomeDaLoja: "Loja Centro", geradoEm: "27/11/2026" };

describe("montarHtmlDre", () => {
  it("traz as linhas, o nome da loja, a paisagem e o pé", () => {
    const html = montarHtmlDre({ dre: dreDeExemplo(), ...base });
    expect(html).toContain("Receita bruta");
    expect(html).toContain("Resultado do mês");
    expect(html).toContain("Loja Centro");
    expect(html).toContain("A4 landscape");
    expect(html).toContain("(−) Taxa da maquininha");
    expect(html).toContain("(=) Resultado bruto");
    expect(html).toContain("Fora do resultado");
    expect(html).toContain("27/11/2026");
  });

  it("todas as linhas abertas, e o % do resultado bruto só dentro dos grupos de despesa", () => {
    const html = montarHtmlDre({ dre: dreDeExemplo(), ...base });
    expect(html).toContain("Pessoal");
    expect(html).toContain("Gerais");
    // Receita bruta e as filhas das despesas: 3 meses-colunas cada. Filhas e netas de despesas_operacionais: 3 linhas x 3 colunas.
    expect(html.match(/do resultado bruto/g)).toHaveLength(3 * 3);
  });

  it("escapa o que vem do cadastro (loja e categoria)", () => {
    const html = montarHtmlDre({ dre: dreDeExemplo(), nomeDaLoja: "Auto <b>Pneus</b> & Cia", geradoEm: "hoje" });
    expect(html).toContain("Salário &lt;fixo&gt;");
    expect(html).not.toContain("Salário <fixo>");
    expect(html).toContain("Auto &lt;b&gt;Pneus&lt;/b&gt; &amp; Cia");
    expect(html).not.toContain("<b>Pneus</b>");
  });

  it("taxa não informada aparece como texto, nunca como R$ 0,00 inventado", () => {
    const html = montarHtmlDre({ dre: dreDeExemplo(), ...base });
    expect(html).toContain("não informadas");
    const comValor = dreDeExemplo({
      linhas: [linha("taxa_maquininha", "Taxa da maquininha", "-", 50, [], { parcial: true })],
    });
    const html2 = montarHtmlDre({ dre: comValor, ...base });
    expect(html2).not.toContain("não informadas");
    expect(html2).toContain("parte não informada");
  });

  it("avisa lançamento sem grupo e mostra o total do que ficou fora do resultado", () => {
    const html = montarHtmlDre({
      dre: dreDeExemplo({ semGrupo: { quantidade: 2, total: 150 }, foraDoResultado: { quantidade: 1, total: 40 } }),
      ...base,
    });
    expect(html).toContain("2 lançamentos ainda sem grupo");
    expect(html).toMatch(/1 lançamento em “Fora do resultado”, somando R\$\s40,00/);
  });
});

describe("montarHtmlDre: avisos que a tela mostra (#1227)", () => {
  const AVISO_TAXA =
    "Falta a taxa da maquininha de parte das vendas no cartão: as Deduções podem estar menores do que são.";
  const FRASE_DEVOLUCAO =
    /As devoluções de OS corrigida \(R\$\s80,00\) também não são despesa: a venda da OS já entra corrigida na Receita bruta\./;

  it("taxa não informada: o aviso vira faixa no topo", () => {
    const html = montarHtmlDre({ dre: dreDeExemplo(), ...base });
    expect(html).toContain(`<p class="faixa">${AVISO_TAXA}</p>`);
  });

  it("taxa parcial: o aviso aparece", () => {
    const dre = dreDeExemplo({
      linhas: [linha("taxa_maquininha", "Taxa da maquininha", "-", 50, [], { parcial: true })],
    });
    expect(montarHtmlDre({ dre, ...base })).toContain(AVISO_TAXA);
  });

  it("taxa filha de Deduções: aparece se alguma coluna falha, não aparece se todas estão informadas", () => {
    const comFalha = dreDeExemplo({
      linhas: [
        linha("deducoes", "Deduções", "-", 50, [
          linha("taxa_maquininha", "Taxa da maquininha", "-", 50, [], { parcial: true }),
        ]),
      ],
    });
    expect(montarHtmlDre({ dre: comFalha, ...base })).toContain(AVISO_TAXA);
    const naoInformada = dreDeExemplo({
      linhas: [
        linha("deducoes", "Deduções", "-", 0, [
          linha("taxa_maquininha", "Taxa da maquininha", "-", 0, [], { naoInformado: true }),
        ]),
      ],
    });
    expect(montarHtmlDre({ dre: naoInformada, ...base })).toContain(AVISO_TAXA);
    const completa = dreDeExemplo({
      linhas: [
        linha("deducoes", "Deduções", "-", 50, [linha("taxa_maquininha", "Taxa da maquininha", "-", 50)]),
      ],
    });
    expect(montarHtmlDre({ dre: completa, ...base })).not.toContain(AVISO_TAXA);
  });

  it("devoluções de OS corrigida: a frase entra no rodapé, com o valor", () => {
    const html = montarHtmlDre({
      dre: dreDeExemplo({ devolucoesDeOs: { quantidade: 2, total: 80 } }),
      ...base,
    });
    expect(html).toMatch(FRASE_DEVOLUCAO);
    expect(html).toMatch(/<p class="rodape">[^<]*As devoluções de OS corrigida/);
  });

  it("sem taxa faltando e sem devolução: nenhuma das duas frases", () => {
    const dre = dreDeExemplo({
      linhas: [linha("taxa_maquininha", "Taxa da maquininha", "-", 50)],
    });
    const html = montarHtmlDre({ dre, ...base });
    expect(html).not.toContain("Falta a taxa da maquininha");
    expect(html).not.toContain("devoluções de OS corrigida");
  });
});
