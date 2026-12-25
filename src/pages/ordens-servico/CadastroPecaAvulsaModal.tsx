import { Modal } from "@/components/Modal";
import { useAuth } from "@/contexts/AuthContext";
import { podeVerCusto } from "@/types/operador";
import type { ItemOS } from "@/types/os";
import type { PecaJanela } from "@/types/peca";
import { PecaForm } from "../estoque/PecaForm";
import {
  cadastrarPecaNova,
  useDadosParaCadastroDePeca,
  valoresIniciaisDaPecaAvulsa,
} from "./pecaAvulsaCadastro";

interface CadastroPecaAvulsaModalProps {
  /** A peça avulsa que está ganhando cadastro: dela vêm o nome, o preço e o custo. */
  item: Pick<ItemOS, "descricao" | "preco_unitario" | "custo_unitario">;
  /** O cadastro da loja, pro aviso de "peça parecida" ao salvar. */
  pecas: PecaJanela[];
  lojaId: string;
  /**
   * A peça foi criada: quem abriu decide o que fazer com ela. Se o estoque
   * inicial não entrou, vem o aviso pra mostrar (aviso, nunca tranca: #909).
   */
  onCadastrada: (peca: PecaJanela, avisoEstoqueInicial: string | null) => Promise<void> | void;
  /** O aviso de peça parecida levou pra uma que já existe. */
  onAbrirExistente?: (peca: PecaJanela) => void;
  onFechar: () => void;
}

/**
 * O cadastro de peça do Estoque (`PecaForm`) numa janela, com nome e preço
 * (e custo) da peça avulsa já preenchidos (#655). Usado na aprovação do
 * orçamento e na emissão da nota.
 */
export function CadastroPecaAvulsaModal({
  item,
  pecas,
  lojaId,
  onCadastrada,
  onAbrirExistente,
  onFechar,
}: CadastroPecaAvulsaModalProps) {
  const verCusto = podeVerCusto(useAuth().operador ?? null);
  const { categorias, regime, csosnSugerido } = useDadosParaCadastroDePeca(lojaId, pecas);

  return (
    <Modal titulo="Cadastrar peça" largura="5xl" onFechar={onFechar}>
      <PecaForm
        // Sem "Ver custo e lucro" o campo nasce vazio; o banco copia o custo
          // da peça avulsa pro cadastro na hora de ligar (0117).
          valoresIniciais={valoresIniciaisDaPecaAvulsa(verCusto ? item : { ...item, custo_unitario: null })}
        pecasDoCadastro={pecas}
        onAbrirExistente={onAbrirExistente}
        categorias={categorias}
        regime={regime}
        csosnSugerido={csosnSugerido}
        onSalvar={async (peca, quantidadeInicial) => {
          const { peca: criada, avisoEstoqueInicial } = await cadastrarPecaNova(
            peca,
            quantidadeInicial,
            lojaId,
            verCusto,
          );
          await onCadastrada(criada, avisoEstoqueInicial);
        }}
        onCancelar={onFechar}
      />
    </Modal>
  );
}
