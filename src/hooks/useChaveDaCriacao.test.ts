// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useChaveDaCriacao } from "./useChaveDaCriacao";

// #1326: a mesma janela repete a mesma chave (repetir depois de "sem resposta"
// não duplica); fechar e abrir de novo é outra ordem.
describe("useChaveDaCriacao", () => {
  it("vale enquanto a janela está aberta e muda depois de fechar", () => {
    const { result, rerender } = renderHook(({ aberta }) => useChaveDaCriacao(aberta), {
      initialProps: { aberta: true },
    });
    const primeira = result.current();
    expect(primeira).toMatch(/^[0-9a-f-]{36}$/);
    rerender({ aberta: true });
    expect(result.current()).toBe(primeira);
    rerender({ aberta: false });
    rerender({ aberta: true });
    expect(result.current()).not.toBe(primeira);
  });
});
