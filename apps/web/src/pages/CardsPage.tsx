import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { CreditCardDTO } from "@poup/shared";
import { fetchCards } from "../lib/api";
import { Card } from "../components/ui/Card";
import { Money } from "../components/ui/Money";
import { Badge } from "../components/ui/Badge";
import { InstitutionLogo } from "../components/ui/InstitutionLogo";
import { CardSkeleton } from "../components/common/Skeleton";
import { EmptyState } from "../components/common/EmptyState";
import { CreditCardIcon } from "../components/icons/Icons";
import { CardLimitBar } from "../components/cards/CardLimitBar";
import { useToast } from "../components/ui/Toast";
import { PagoEmParte } from "../components/cards/PagoEmParte";
import { calendarioDaFatura, COR_DA_FATURA, diaEMes, prazo, ROTULO_DA_FATURA } from "../lib/cards";

export function CardsPage() {
  const [cards, setCards] = useState<CreditCardDTO[] | null>(null);
  const toast = useToast();

  useEffect(() => {
    fetchCards()
      .then(setCards)
      .catch((err) => {
        toast.error(err?.message || "Não foi possível carregar os cartões.");
        setCards([]);
      });
  }, []);

  const totalAberto = (cards ?? []).reduce((s, c) => s + c.openBill.remaining, 0);
  const totalFechado = (cards ?? []).reduce((s, c) => s + (c.closedBill?.remaining ?? 0), 0);

  return (
    <div className="flex flex-col gap-6 anim-fade-up">
      <div className="flex flex-col gap-1">
        <h1 className="font-display font-extrabold text-xl sm:text-2xl md:text-3xl tracking-tight">
          Cartões
        </h1>
        {cards && cards.length > 0 && (
          <p className="text-xs md:text-sm text-text-secondary">
            <Money value={totalAberto} /> em faturas abertas
            {totalFechado > 0 && (
              <>
                {" "}
                · <Money value={totalFechado} /> fechadas a pagar
              </>
            )}
          </p>
        )}
      </div>

      {cards === null ? (
        <div className="grid gap-6 md:grid-cols-2">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : cards.length === 0 ? (
        <EmptyState
          icon={CreditCardIcon}
          title="Nenhum cartão de crédito"
          description="Os cartões aparecem aqui quando uma conexão traz uma conta de crédito — ou quando você marca uma conta como cartão no Perfil."
        />
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {cards.map((card) => (
            <Link key={card.accountId} to={`/cartoes/${card.accountId}`} className="focus-ring rounded-card group">
              <Card variant="widget" className="h-full group-hover:border-primary/40 transition-colors">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <InstitutionLogo
                      name={card.institutionName}
                      imageUrl={card.institutionImageUrl}
                      customImageUrl={card.customImageUrl}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="font-display font-bold text-sm md:text-base truncate">{card.name}</p>
                      <p className="text-[11px] text-text-secondary truncate">{card.institutionName}</p>
                    </div>
                  </div>
                  <Badge variant={COR_DA_FATURA[card.openBill.status]} size="sm">
                    {ROTULO_DA_FATURA[card.openBill.status]}
                  </Badge>
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-text-secondary">Fatura atual</span>
                  <span className="font-display font-extrabold text-2xl tracking-tight tnum">
                    <Money value={card.openBill.amount} />
                  </span>
                  <span className="text-[11px] text-text-secondary">{calendarioDaFatura(card.openBill)}</span>
                  <PagoEmParte bill={card.openBill} />
                </div>

                {card.closedBill && (
                  <div className="flex items-center justify-between gap-2 rounded-ctl bg-warning-soft/60 px-3 py-2 text-xs">
                    <span>
                      Fatura fechada vence {prazo(card.closedBill.dueDate)} ({diaEMes(card.closedBill.dueDate)})
                    </span>
                    <span className="font-display font-bold tnum">
                      <Money value={card.closedBill.remaining} />
                    </span>
                  </div>
                )}

                {card.limit ? (
                  <CardLimitBar limit={card.limit} compact />
                ) : (
                  <p className="text-[11px] text-text-secondary">Limite não informado.</p>
                )}
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
