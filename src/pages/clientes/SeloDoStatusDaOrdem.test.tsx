// @vitest-environment jsdom
/**
 * O selo da OS nas fichas tem a mesma cor e palavra do da lista de OS
 * (`SeloDaOrdem`), menos o "faturada", que lá depende das notas (#1097).
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { screen } from "@/testes/tela";
import { SeloDoStatusDaOrdem } from "./SeloDoStatusDaOrdem";

describe("SeloDoStatusDaOrdem", () => {
  it.each([
    ["em_andamento", "Em andamento", "info"],
    ["concluida", "Concluída", "atencao"],
    ["faturada", "Faturada", "ok"],
    ["orcamento", "Orçamento", "neutro"],
    ["recusado", "Recusado", "perigo"],
  ] as const)("%s: \"%s\", na cor %s", (status, palavra, cor) => {
    render(<SeloDoStatusDaOrdem status={status} />);
    expect(screen.getByText(palavra).closest("[data-selo]")).toHaveAttribute("data-selo", cor);
  });
});
