import React from "react";
import type { CreditCardLimitDTO } from "@poup/shared";
import { ProgressBar } from "../ui/ProgressBar";
import { Money } from "../ui/Money";
import { statusDoLimite } from "../../lib/cards";

interface CardLimitBarProps {
  limit: CreditCardLimitDTO;
  /** Compacto: uma linha de texto so, para o widget do painel. */
  compact?: boolean;
}

/**
 * O limite como o app do banco mostra: quanto foi usado, quanto sobra, de
 * quanto.
 *
 * "Usado" nao e a fatura atual — inclui as parcelas que ainda vao cair. A nota
 * de rodape diz de onde veio o numero quando ele e estimativa, porque uma
 * estimativa abaixo do real e pior que nenhum numero se ninguem avisar.
 */
export function CardLimitBar({ limit, compact = false }: CardLimitBarProps) {
  const status = statusDoLimite(limit);
  const corDoDisponivel =
    status === "exceeded" ? "text-error" : status === "warning" ? "text-warning" : "text-text-primary";

  if (compact) {
    return (
      <div className="flex flex-col gap-1.5">
        <ProgressBar value={limit.used} max={limit.total} status={status} size="sm" />
        <div className="flex items-center justify-between gap-2 text-[11px] text-text-secondary">
          <span>
            <span className={`font-semibold ${corDoDisponivel}`}>
              <Money value={limit.available} />
            </span>{" "}
            disponível
          </span>
          <span className="tnum">{limit.percentage}% usado</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <ProgressBar value={limit.used} max={limit.total} status={status} size="lg" />
      <div className="grid grid-cols-3 gap-3">
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="text-[11px] text-text-secondary">Usado</span>
          <span className="font-display font-bold text-sm md:text-base tnum truncate">
            <Money value={limit.used} />
          </span>
        </div>
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="text-[11px] text-text-secondary">Disponível</span>
          <span className={`font-display font-bold text-sm md:text-base tnum truncate ${corDoDisponivel}`}>
            <Money value={limit.available} />
          </span>
        </div>
        <div className="flex flex-col gap-0.5 min-w-0 text-right">
          <span className="text-[11px] text-text-secondary">Limite total</span>
          <span className="font-display font-bold text-sm md:text-base tnum truncate">
            <Money value={limit.total} />
          </span>
        </div>
      </div>
      {(limit.usageSource !== "INSTITUTION" || limit.limitSource === "MANUAL") && (
        <p className="text-[11px] text-text-secondary">
          {limit.limitSource === "MANUAL" && "Limite informado por você. "}
          {limit.usageSource === "BALANCE" &&
            "O uso é o saldo do cartão que o banco informa — o mesmo \"limite comprometido\" do app dele."}
          {limit.usageSource === "ESTIMATED" &&
            "O banco não informa o limite disponível: o uso é a soma das faturas em aberto e das parcelas futuras que o app conhece."}
        </p>
      )}
    </div>
  );
}
