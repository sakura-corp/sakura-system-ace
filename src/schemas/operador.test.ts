import { describe, expect, it } from "vitest";
import { criarOperadorFormSchema } from "./operador";

const base = { nome: "João", senha: "123456", admin: false, permissoes: [], ativo: true, lojaIds: ["loja-1"] };

describe("usuário do operador (#1195)", () => {
  const schema = criarOperadorFormSchema(false);
  it.each(["joao silva", "joão", "jo@o", " joao silva ", "joao/silva", ".joao", "-joao"])(
    "recusa %j",
    (usuario) => {
      const r = schema.safeParse({ ...base, usuario });
      expect(r.success).toBe(false);
      if (!r.success) expect(r.error.issues[0].message).toMatch(/não pode ter espaço, acento nem símbolo/);
    },
  );
  it.each(["joao", "Joao.Silva", "joao_silva-2", "9joao", " joao "])("aceita %j", (usuario) => {
    expect(schema.safeParse({ ...base, usuario }).success).toBe(true);
  });
  it("vazio continua dizendo que é obrigatório", () => {
    const r = schema.safeParse({ ...base, usuario: "" });
    expect(!r.success && r.error.issues[0].message).toBe("Usuário é obrigatório.");
  });
  it("na edição o usuário antigo fora da regra não trava", () => {
    expect(criarOperadorFormSchema(true).safeParse({ ...base, senha: "", usuario: "Maria da Silva" }).success).toBe(true);
  });
});
