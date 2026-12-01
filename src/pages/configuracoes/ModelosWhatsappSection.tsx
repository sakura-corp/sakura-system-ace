import { useEffect, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type UseFormRegister } from "react-hook-form";
import { buscarContatoContabilidade, salvarContatoContabilidade } from "@/lib/contabilidade";
import { salvarLinkAvaliacao } from "@/lib/configuracoes";
import { mensagemDeErro } from "@/lib/errors";
import { salvarModeloWhatsapp, textoDoModelo } from "@/lib/modelosWhatsapp";
import { MODELOS_WHATSAPP, type ChaveModeloWhatsapp } from "@/schemas/whatsapp";
import {
  contatoEstaVazio,
  contatoParaSalvar,
  contatoVazio,
  mensagensWhatsappSchema,
  type MensagensWhatsappFormValores,
} from "@/schemas/mensagensWhatsapp";
import { Botao } from "@/components/Botao";
import { useConfirmar } from "@/components/JanelaDeConfirmar";
import { AvisoDeSalvo } from "./pecas";
import { AvisoDeErro } from "@/components/Aviso";

interface ModelosWhatsappSectionProps {
  modelos: Record<string, string>;
  lojaId: string;
  /** O link de avaliação no Google já salvo; "" quando a loja não tem. */
  linkAvaliacao: string;
  onSalvo: () => Promise<void>;
}

type Valores = MensagensWhatsappFormValores;

/** Uma cópia dos valores, pra comparar com o que já está gravado. */
function copiar(valores: Valores): Valores {
  return { link: valores.link, contato: { ...valores.contato }, modelos: { ...valores.modelos } };
}

/**
 * Os textos que o sistema abre no WhatsApp, editáveis por loja (item FN-03),
 * com o link de avaliação e o contato da contabilidade.
 *
 * Ficam editáveis porque cada loja fala do seu jeito, e o que o dono manda
 * pro cliente dele é decisão dele.
 *
 * Um "Salvar" só pra seção inteira (#1100; #1079, item 3): antes era um por
 * bloco (o link, o contato e cada modelo), e não dava pra saber o que tinha
 * ficado sem salvar. Ele grava SÓ o que mudou: um modelo que ninguém mexeu não
 * vira texto da loja, e continua acompanhando o texto padrão.
 */
export function ModelosWhatsappSection({
  modelos,
  lojaId,
  linkAvaliacao,
  onSalvo,
}: ModelosWhatsappSectionProps) {
  // key: trocar de loja remonta o formulário e busca o contato da outra.
  return (
    <FormularioDeMensagens
      key={lojaId}
      modelos={modelos}
      lojaId={lojaId}
      linkAvaliacao={linkAvaliacao}
      onSalvo={onSalvo}
    />
  );
}

function FormularioDeMensagens({
  modelos,
  lojaId,
  linkAvaliacao,
  onSalvo,
}: ModelosWhatsappSectionProps) {
  const { confirmar, janela } = useConfirmar();
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<"salvo" | "apagado" | "nada" | "cancelado" | null>(null);
  // O erro da carga do contato fica junto do contato, e não some quando a
  // pessoa salva as mensagens (os campos continuam travados por causa dele).
  const [erroContato, setErroContato] = useState<string | null>(null);
  // O contato vem de outra tabela, numa busca própria. Carga que falhou: os
  // campos ficam travados e ele não é gravado, senão um "Salvar" em branco
  // apagaria o contato que está guardado e a tela não chegou a mostrar.
  const [carregandoContato, setCarregandoContato] = useState(true);
  const [contatoFalhou, setContatoFalhou] = useState(false);
  const contatoTravado = carregandoContato || contatoFalhou;

  const iniciais: Valores = {
    link: linkAvaliacao,
    contato: contatoVazio,
    modelos: Object.fromEntries(
      MODELOS_WHATSAPP.map((m) => [m.chave, textoDoModelo(modelos, m.chave)]),
    ),
  };
  // O que está gravado no banco, pra saber o que mudou. Anda junto com cada
  // parte que o "Salvar" grava com sucesso.
  const gravadoRef = useRef<Valores>(copiar(iniciais));

  const {
    register,
    handleSubmit,
    setValue,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<Valores>({
    resolver: zodResolver(mensagensWhatsappSchema),
    defaultValues: iniciais,
  });

  useEffect(() => {
    let cancelado = false;
    buscarContatoContabilidade(lojaId)
      .then((contato) => {
        if (cancelado) return;
        const carregado = contato
          ? { nome: contato.nome, whatsapp: contato.whatsapp ?? "", email: contato.email ?? "" }
          : contatoVazio;
        gravadoRef.current.contato = { ...carregado };
        resetField("contato.nome", { defaultValue: carregado.nome });
        resetField("contato.whatsapp", { defaultValue: carregado.whatsapp });
        resetField("contato.email", { defaultValue: carregado.email });
      })
      .catch((err) => {
        if (cancelado) return;
        console.error("Erro ao carregar o contato da contabilidade:", err);
        setContatoFalhou(true);
        setErroContato(mensagemDeErro(err));
      })
      .finally(() => {
        if (!cancelado) setCarregandoContato(false);
      });
    return () => {
      cancelado = true;
    };
  }, [lojaId, resetField]);

  async function aoSubmeter(valores: Valores) {
    setErro(null);
    setAviso(null);
    const gravado = gravadoRef.current;
    const linkMudou = valores.link !== gravado.link.trim();
    const contatoMudou =
      !contatoTravado &&
      (["nome", "whatsapp", "email"] as const).some(
        (campo) => valores.contato[campo] !== gravado.contato[campo],
      );
    const modelosMudados = MODELOS_WHATSAPP.map((m) => m.chave).filter(
      (chave) => valores.modelos[chave] !== gravado.modelos[chave],
    );

    if (!linkMudou && !contatoMudou && modelosMudados.length === 0) {
      setAviso("nada");
      return;
    }

    const contatoNovo = contatoParaSalvar(valores.contato);
    if (contatoMudou && contatoNovo === null && !contatoEstaVazio(gravado.contato)) {
      const certeza = await confirmar({
        acao: "Apagar o contato da contabilidade",
        item: gravado.contato.nome.trim() || undefined,
        explicacao: "Os campos do contato estão vazios. Salvando, ele sai desta loja.",
        botao: "Apagar contato",
      });
      if (!certeza) {
        setAviso("cancelado");
        return;
      }
    }

    // O link e os modelos vêm da página: o que gravou faz ela recarregar,
    // mesmo que outra parte falhe depois (senão, ao reabrir a seção, a tela
    // mostraria o valor velho do que já está no banco).
    let paginaPrecisaRecarregar = false;
    try {
      if (linkMudou) {
        await salvarLinkAvaliacao(lojaId, valores.link || null);
        gravado.link = valores.link;
        paginaPrecisaRecarregar = true;
      }
      if (contatoMudou) {
        await salvarContatoContabilidade(lojaId, contatoNovo);
        gravado.contato = { ...valores.contato };
      }
      // Todos tentam, mesmo se um falhar; o erro aparece depois.
      const resultados = await Promise.allSettled(
        modelosMudados.map(async (chave) => {
          await salvarModeloWhatsapp(lojaId, chave as ChaveModeloWhatsapp, valores.modelos[chave]);
          gravado.modelos[chave] = valores.modelos[chave];
          paginaPrecisaRecarregar = true;
        }),
      );
      const falha = resultados.find((r) => r.status === "rejected");
      if (falha) throw falha.reason;
      setAviso("salvo");
    } catch (err) {
      console.error("Erro ao salvar as mensagens de WhatsApp:", err);
      setErro(mensagemDeErro(err));
    } finally {
      if (paginaPrecisaRecarregar) await onSalvo();
    }
  }

  async function apagarContato() {
    const gravado = gravadoRef.current.contato;
    const certeza = await confirmar({
      acao: "Apagar o contato da contabilidade",
      item: gravado.nome.trim() || undefined,
      explicacao: "O pacote das notas do mês fica sem destino até você cadastrar outro.",
      botao: "Apagar contato",
    });
    if (!certeza) return;
    setErro(null);
    setAviso(null);
    try {
      await salvarContatoContabilidade(lojaId, null);
      gravadoRef.current.contato = { ...contatoVazio };
      resetField("contato.nome", { defaultValue: "" });
      resetField("contato.whatsapp", { defaultValue: "" });
      resetField("contato.email", { defaultValue: "" });
      setAviso("apagado");
    } catch (err) {
      console.error("Erro ao apagar o contato da contabilidade:", err);
      setErro(mensagemDeErro(err));
    }
  }

  const classeRotulo = "block text-rotulo font-medium text-texto-2";
  const classeBloco = "border-t border-linha pt-6";

  return (
    <form
      onSubmit={handleSubmit(aoSubmeter)}
      // Voltou a mexer: o "salvo" some, senão ele mente sobre uma mudança não salva.
      onChange={() => setAviso(null)}
      noValidate
      className="space-y-6"
    >
      <div>
        <label htmlFor="link-avaliacao" className="block text-corpo font-semibold text-texto">
          Link de avaliação no Google
        </label>
        <p className="mt-1 text-rotulo text-texto-2">
          Sem o link, o botão Avaliação não aparece na ordem de serviço nem na venda de balcão.
          Deixe vazio e salve para apagar.
        </p>
        <input
          id="link-avaliacao"
          type="text"
          inputMode="url"
          placeholder="https://g.page/r/..."
          {...register("link")}
          aria-invalid={errors.link ? true : undefined}
          className="sakura-campo mt-3"
        />
        {errors.link && (
          <span className="mt-1 block text-rotulo text-perigo">{errors.link.message}</span>
        )}
      </div>

      <div className={classeBloco}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h4 className="text-corpo font-semibold text-texto">Contato da contabilidade</h4>
            <p className="mt-1 text-rotulo text-texto-2">
              Pra quem vai o pacote das notas do mês. Com o WhatsApp, a Central do dia ganha o botão
              Abrir conversa.
            </p>
          </div>
          <Botao
            variante="fantasma"
            tamanho="pequeno"
            disabled={isSubmitting || contatoTravado}
            onClick={apagarContato}
            className="text-perigo! hover:bg-perigo/[0.13]!"
          >
            Apagar contato
          </Botao>
        </div>

        {erroContato && (
          <AvisoDeErro className="mt-4">
            Não deu pra carregar o contato, então ele fica travado (as mensagens ainda salvam).{" "}
            {erroContato}
          </AvisoDeErro>
        )}
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="min-w-0">
            <label htmlFor="contab-nome" className={classeRotulo}>
              Nome da contabilidade
            </label>
            <input
              id="contab-nome"
              type="text"
              disabled={contatoTravado}
              {...register("contato.nome")}
              aria-invalid={errors.contato?.nome ? true : undefined}
              className="sakura-campo mt-2"
            />
            {errors.contato?.nome && (
              <span className="mt-1 block text-rotulo text-perigo">
                {errors.contato.nome.message}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <label htmlFor="contab-whatsapp" className={classeRotulo}>
              WhatsApp da contabilidade
            </label>
            <input
              id="contab-whatsapp"
              type="text"
              inputMode="tel"
              placeholder="(11) 90000-0000"
              disabled={contatoTravado}
              {...register("contato.whatsapp")}
              aria-invalid={errors.contato?.whatsapp ? true : undefined}
              className="sakura-campo mt-2"
            />
            {errors.contato?.whatsapp && (
              <span className="mt-1 block text-rotulo text-perigo">
                {errors.contato.whatsapp.message}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <label htmlFor="contab-email" className={classeRotulo}>
              E-mail da contabilidade
            </label>
            <input
              id="contab-email"
              type="text"
              inputMode="email"
              disabled={contatoTravado}
              {...register("contato.email")}
              aria-invalid={errors.contato?.email ? true : undefined}
              className="sakura-campo mt-2"
            />
            {errors.contato?.email && (
              <span className="mt-1 block text-rotulo text-perigo">
                {errors.contato.email.message}
              </span>
            )}
          </div>
        </div>
      </div>

      {MODELOS_WHATSAPP.map((modelo) => (
        <ModeloEditavel
          key={modelo.chave}
          chave={modelo.chave}
          titulo={modelo.titulo}
          descricao={modelo.descricao}
          marcadores={modelo.marcadores}
          register={register}
          aoVoltarAoPadrao={() => {
            setValue(`modelos.${modelo.chave}`, modelo.padrao);
            setAviso(null);
          }}
          className={classeBloco}
        />
      ))}

      {/* O "Salvar" da seção inteira, grudado no pé enquanto a seção rola: são
          9 textos, e o botão no fim ficaria longe de quem mexeu no primeiro. */}
      <div className="sticky bottom-0 z-10 -mx-6 -mb-6 rounded-b-[1.125rem] border-t border-linha bg-cartao px-6 py-4">
        {erro && <AvisoDeErro className="mb-4">{erro}</AvisoDeErro>}
        <div className="flex flex-wrap items-center justify-end gap-4">
          {aviso === "salvo" && <AvisoDeSalvo>Mensagens salvas.</AvisoDeSalvo>}
          {aviso === "apagado" && <AvisoDeSalvo>Contato apagado.</AvisoDeSalvo>}
          {(aviso === "nada" || aviso === "cancelado") && (
            <p role="status" className="text-corpo text-texto-2">
              {aviso === "nada"
                ? "Nada mudou desde o último salvar."
                : "Nada foi salvo. Preencha o contato de novo ou salve pra apagar."}
            </p>
          )}
          <Botao type="submit" variante="principal" ocupado={isSubmitting}>
            {isSubmitting ? "Salvando..." : "Salvar mensagens"}
          </Botao>
        </div>
      </div>
      {janela}
    </form>
  );
}

function ModeloEditavel({
  chave,
  titulo,
  descricao,
  marcadores,
  register,
  aoVoltarAoPadrao,
  className,
}: {
  chave: ChaveModeloWhatsapp;
  titulo: string;
  descricao: string;
  marcadores: string[];
  register: UseFormRegister<Valores>;
  aoVoltarAoPadrao: () => void;
  className: string;
}) {
  return (
    <section className={className}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h4 className="text-corpo font-semibold text-texto">{titulo}</h4>
          <p className="mt-1 text-rotulo text-texto-2">{descricao}</p>
          <p className="mt-1 text-rotulo text-texto-2">
            Marcadores que este modelo troca pelo valor de verdade:{" "}
            <span className="font-medium text-texto">{marcadores.join(", ")}</span>
          </p>
        </div>
        <Botao
          variante="fantasma"
          tamanho="pequeno"
          aria-label={`Voltar ao texto padrão: ${titulo}`}
          onClick={aoVoltarAoPadrao}
        >
          Voltar ao texto padrão
        </Botao>
      </div>
      <textarea
        {...register(`modelos.${chave}`)}
        rows={5}
        aria-label={titulo}
        className="sakura-campo mt-4"
      />
    </section>
  );
}
