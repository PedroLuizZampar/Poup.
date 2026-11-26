import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import type { CreditCardDTO } from "@poup/shared";
import { Card } from "../ui/Card";
import { Money } from "../ui/Money";
import { ProgressBar } from "../ui/ProgressBar";
import { formatMonthFull } from "../../lib/date";
import { proximasFaturas, ROTULO_DA_FATURA } from "../../lib/cards";

/**
 * O que os cartoes ja comprometeram, fatura a fatura: a fechada, a aberta e as
 * futuras que ja tem parcela. Com mais de um cartao, os valores somam por mes.
 */
export function UpcomingBillsWidget({ cards }: { cards: CreditCardDTO[] }) {
  const faturas = useMemo(() => proximasFaturas(cards), [cards]);
  if (cards.length === 0 || faturas.length === 0) return null;

  const comprometido = cards.reduce((s, c) => s + c.committedTotal, 0);
  const maior = Math.max(1, ...faturas.map((f) => f.amount));

  return (
    <Card
      variant="widget"
      title="Próximas faturas"
      subtitle={
        <>
          <Money value={comprometido} /> já comprometidos
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {faturas.map((f) => {
          const destino = f.accountId
            ? `/cartoes/${f.accountId}${f.isOpen ? "" : `?fatura=${f.month}`}`
            : "/cartoes";
          return (
            <Link
              key={f.month}
              to={destino}
              className="flex flex-col gap-1.5 rounded-tile focus-ring group"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold group-hover:text-primary transition-colors">
                  {formatMonthFull(f.month)}
                  {f.status && (
                    <span className="ml-1.5 font-normal text-text-secondary">
                      {ROTULO_DA_FATURA[f.status].toLowerCase()}
                    </span>
                  )}
                </span>
                <span className="font-display font-bold tnum">
                  <Money value={f.amount} />
                </span>
              </div>
              <ProgressBar
                value={f.amount}
                max={maior}
                size="sm"
                status={f.status === "CLOSED" ? "warning" : "ok"}
              />
            </Link>
          );
        })}
      </div>
    </Card>
  );
}
