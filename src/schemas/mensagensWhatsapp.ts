import { z } from "zod";
import { contatoContabilidadeSchema } from "./contatoContabilidade";
import { linkAvaliacaoSchema } from "./whatsapp";

/**
 * A seção "Mensagens de WhatsApp" inteira num formulário só (#1100; #1079,
 * item 3): o link de avaliação, o contato da contabilidade e os modelos, com
 * um "Salvar" só no fim.
 *
 * O contato todo vazio quer dizer "apagar" e não passa pela validação (que
 * pede o nome); com qualquer campo preenchido, valem as regras de sempre.
 */
export const contatoVazio = { nome: "", whatsapp: "", email: "" };

export function contatoEstaVazio(contato: { nome: string; whatsapp: string; email: string }) {
  return !contato.nome.trim() && !contato.whatsapp.trim() && !contato.email.trim();
}

export const mensagensWhatsappSchema = z.object({
  link: linkAvaliacaoSchema.shape.link,
  contato: z
    .object({ nome: z.string(), whatsapp: z.string(), email: z.string() })
    .superRefine((contato, ctx) => {
      if (contatoEstaVazio(contato)) return;
      const resultado = contatoContabilidadeSchema.safeParse(contato);
      if (resultado.success) return;
      for (const problema of resultado.error.issues) {
        ctx.addIssue({ code: "custom", message: problema.message, path: problema.path });
      }
    }),
  modelos: z.record(z.string(), z.string()),
});

export type MensagensWhatsappFormValores = z.infer<typeof mensagensWhatsappSchema>;

/** O contato como vai pro banco: aparado, ou `null` (apagar) quando está todo vazio. */
export function contatoParaSalvar(contato: MensagensWhatsappFormValores["contato"]) {
  if (contatoEstaVazio(contato)) return null;
  return {
    nome: contato.nome.trim(),
    whatsapp: contato.whatsapp.trim(),
    email: contato.email.trim(),
  };
}
