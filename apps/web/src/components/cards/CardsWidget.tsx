import React from "react";
import { Link } from "react-router-dom";
import type { CreditCardDTO } from "@poup/shared";
import { Card } from "../ui/Card";
import { Money } from "../ui/Money";
import { Badge } from "../ui/Badge";
import { InstitutionLogo } from "../ui/InstitutionLogo";
import { CardLimitBar } from "./CardLimitBar";
import { PagoEmParte } from "./PagoEmParte";
import { calendarioDaFatura, diaEMes, prazo } from "../../lib/cards";

/**
 * Os cartoes no painel: a fatura aberta, o calendario e o limite, um por linha.
 *
 * E a porta de entrada da tela do cartao no celular — a barra inferior ja esta
 * no teto de cinco abas, e o cartao e coisa de olhar todo dia, nao de achar no
 * Perfil.
 */
export function CardsWidget({ cards }: { cards: CreditCardDTO[] }) {
  if (cards.length === 0) return null;

  return (
    <Card
      variant="widget"
      title="Cartões de crédito"
      action={
        <Link to="/cartoes" className="text-xs font-semibold text-primary hover:underline">
          Ver faturas
        </Link>
      }
    >
      <div className="flex flex-col divide-y divide-border/60">
        {cards.map((card) => (
          <Link
            key={card.accountId}
            to={`/cartoes/${card.accountId}`}
            className="py-3 first:pt-0 last:pb-0 flex flex-col gap-2.5 rounded-tile focus-ring group"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <InstitutionLogo
                  name={card.institutionName}
                  imageUrl={card.institutionImageUrl}
                  customImageUrl={card.customImageUrl}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="font-semibold text-xs text-text-primary truncate group-hover:text-primary transition-colors">
                    {card.name}
                  </p>
                  <p className="text-[11px] text-text-secondary truncate">
                    {calendarioDaFatura(card.openBill)}
                  </p>
                  <PagoEmParte bill={card.openBill} />
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[11px] text-text-secondary">
                  {card.openBill.status === "PAID" ? "Fatura paga" : "Fatura atual"}
                </p>
                <p
                  className={`font-display font-bold text-sm tnum ${
                    card.openBill.status === "PAID" ? "text-income" : "text-expense"
                  }`}
                >
                  <Money value={card.openBill.amount} />
                </p>
              </div>
            </div>

            {card.closedBill && (
              <div className="flex items-center justify-between gap-2 rounded-ctl bg-warning-soft/60 px-2.5 py-1.5">
                <span className="text-[11px] text-text-primary">
                  <Badge variant="warning" size="sm" className="mr-1.5">
                    Fechada
                  </Badge>
                  vence {prazo(card.closedBill.dueDate)} ({diaEMes(card.closedBill.dueDate)})
                </span>
                <span className="font-display font-bold text-xs tnum">
                  <Money value={card.closedBill.remaining} />
                </span>
              </div>
            )}

            {card.limit ? (
              <CardLimitBar limit={card.limit} compact />
            ) : (
              <p className="text-[11px] text-text-secondary">
                Limite não informado pelo banco — dá para cadastrar na tela do cartão.
              </p>
            )}
          </Link>
        ))}
      </div>
    </Card>
  );
}
