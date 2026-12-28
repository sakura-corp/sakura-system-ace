// @vitest-environment jsdom
/**
 * A referência da nota pendente sobrevive ao fechar da janela: é ela que
 * impede emitir de novo (com referência nova) uma nota que já foi enviada e
 * pode já estar autorizada.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { guardarNotaPendente, lerEnvioPendente, lerNotaPendente, limparNotaPendente } from "./notaPendente";

const REF = "os51-nfsen-1797000000000";

beforeEach(() => {
  localStorage.clear();
});

describe("nota pendente guardada neste computador", () => {
  it("guarda e lê a mesma referência, por loja, OS e tipo", () => {
    guardarNotaPendente("loja-1", "os-1", "NFS-e", REF);
    expect(lerNotaPendente("loja-1", "os-1", "NFS-e", 51)).toBe(REF);
    // Outra OS, outra loja ou outro tipo de nota não enxergam esta referência.
    expect(lerNotaPendente("loja-1", "os-2", "NFS-e", 52)).toBeNull();
    expect(lerNotaPendente("loja-2", "os-1", "NFS-e", 51)).toBeNull();
    expect(lerNotaPendente("loja-1", "os-1", "NFC-e", 51)).toBeNull();
  });

  it("limpar esquece a referência (nota registrada ou rejeição definitiva)", () => {
    guardarNotaPendente("loja-1", "os-1", "NFS-e", REF);
    limparNotaPendente("loja-1", "os-1", "NFS-e");
    expect(lerNotaPendente("loja-1", "os-1", "NFS-e", 51)).toBeNull();
  });

  it("referência de outra OS ou de outro tipo é descartada, não trava a emissão", () => {
    guardarNotaPendente("loja-1", "os-1", "NFS-e", "os99-nfsen-1797000000000");
    expect(lerNotaPendente("loja-1", "os-1", "NFS-e", 51)).toBeNull();
    guardarNotaPendente("loja-1", "os-1", "NFS-e", "os51-nfce-1797000000000");
    expect(lerNotaPendente("loja-1", "os-1", "NFS-e", 51)).toBeNull();
    guardarNotaPendente("loja-1", "os-1", "NFS-e", "lixo");
    expect(lerNotaPendente("loja-1", "os-1", "NFS-e", 51)).toBeNull();
  });

  it("aceita a referência do caminho municipal e a do emissor próprio", () => {
    guardarNotaPendente("loja-1", "os-1", "NFS-e", "os51-nfse-1797000000000");
    expect(lerNotaPendente("loja-1", "os-1", "NFS-e", 51)).toBe("os51-nfse-1797000000000");
    guardarNotaPendente("loja-1", "os-1", "NFC-e", "os51-nfce-proprio-1797000000000");
    expect(lerNotaPendente("loja-1", "os-1", "NFC-e", 51)).toBe("os51-nfce-proprio-1797000000000");
  });
});

describe("o envio do emissor próprio, guardado junto da referência", () => {
  const PROPRIA = "os51-nfce-proprio-1797000000000";
  const ENVIO = { identificador: "3".repeat(44), xmlAssinado: "<NFe/>" };

  it("guarda, lê de volta e some junto com a referência", () => {
    guardarNotaPendente("loja-1", "os-1", "NFC-e", PROPRIA, ENVIO);
    expect(lerNotaPendente("loja-1", "os-1", "NFC-e", 51)).toBe(PROPRIA);
    expect(lerEnvioPendente("loja-1", "os-1", "NFC-e", PROPRIA)).toEqual(ENVIO);
    limparNotaPendente("loja-1", "os-1", "NFC-e");
    expect(lerEnvioPendente("loja-1", "os-1", "NFC-e", PROPRIA)).toBeNull();
    expect(localStorage).toHaveLength(0);
  });

  it("guardar de novo só a referência não apaga o envio dela", () => {
    guardarNotaPendente("loja-1", "os-1", "NFC-e", PROPRIA, ENVIO);
    guardarNotaPendente("loja-1", "os-1", "NFC-e", PROPRIA);
    expect(lerEnvioPendente("loja-1", "os-1", "NFC-e", PROPRIA)).toEqual(ENVIO);
  });

  it("envio de outra referência, ou estragado, não vale", () => {
    guardarNotaPendente("loja-1", "os-1", "NFC-e", PROPRIA, ENVIO);
    expect(lerEnvioPendente("loja-1", "os-1", "NFC-e", "os51-nfce-proprio-2")).toBeNull();
    for (const lixo of ["{", "null", "1", `{"ref":"${PROPRIA}"}`]) {
      localStorage.setItem("sakura.nota-pendente.loja-1.os-1.NFC-e.envio", lixo);
      expect(lerEnvioPendente("loja-1", "os-1", "NFC-e", PROPRIA)).toBeNull();
    }
  });
});
