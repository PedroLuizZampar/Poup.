import React from "react";
import type { TransactionDTO } from "@poup/shared";

export interface InstallmentBadgeProps {
  transaction: TransactionDTO;
}

/**
 * O selo `3/10` ao lado da descricao.
 *
 * So anuncia. O detalhamento das parcelas — quais cairam, quais foram pagas,
 * qual venceu — mora no modal da transacao, que a linha inteira ja abre.
 *
 * Ele ja foi um dropdown que abria a lista ali mesmo, dentro da grid. Duas
 * coisas competindo pelo mesmo clique numa linha que tambem e um botao: o selo
 * precisava interceptar o evento para o modal nao abrir junto, e o resultado
 * era uma lista de oito parcelas espremida numa linha de tabela. O modal tem
 * espaco, ja e o lugar do detalhe, e nao disputa clique com ninguem.
 */
export function InstallmentBadge({ transaction }: InstallmentBadgeProps) {
  if (!transaction.installmentTotal) return null;

  return (
    <span
      title={`Parcela ${transaction.installmentIndex} de ${transaction.installmentTotal} — abra a transação para ver todas`}
      className="shrink-0 text-[10px] font-bold tnum px-1.5 py-0.5 rounded-chip bg-surface-sunken border border-border text-text-secondary select-none"
    >
      {transaction.installmentIndex}/{transaction.installmentTotal}
    </span>
  );
}
