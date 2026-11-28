import React, { KeyboardEvent, memo } from "react";
import type { CategoryDTO, HouseholdMemberDTO, TransactionDTO } from "@poup/shared";
import { CategoryTile } from "../ui/CategoryTile";
import { CategoryChip } from "../ui/CategoryChip";
import { Money } from "../ui/Money";
import { UserAvatar } from "../ui/UserAvatar";
import { InstallmentBadge } from "./InstallmentBadge";
import { formatDate } from "../../lib/format";

export interface TransactionRowProps {
  tx: TransactionDTO;
  /** A categoria a exibir; nula quando a transação ainda não tem uma. */
  cat: CategoryDTO | null;
  /** Quem é o dono, quando o espaço tem mais de uma pessoa. */
  dono: HouseholdMemberDTO | null;
  /** Precisa ser estável entre renders: é o que deixa o `memo` valer. */
  onOpen: (tx: TransactionDTO) => void;
}

function selo(compensada: boolean) {
  if (!compensada) return null;

  return (
    <span
      title="Compensada por um estorno — fora dos totais"
      className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-chip bg-surface-sunken border border-border text-text-secondary"
    >
      Compensado
    </span>
  );
}

/**
 * Como uma linha compensada se apresenta: apagada e riscada.
 *
 * O risco é a afirmação — este valor não conta mais —, e o apagado é o que tira
 * a linha do primeiro plano sem escondê-la, porque é por ela que se desfaz a
 * compensação. A dose é leve de propósito: sumir seria mentira, já que a
 * transação continua no extrato do banco.
 */
const RISCADO = "line-through decoration-text-disabled";

/*
 * As duas formas da linha são `memo`: digitar na busca redesenha a página a cada
 * letra, e sem isso redesenhava junto centenas de linhas que não mudaram.
 */

/** A linha no celular: um cartão inteiro clicável. */
export const TransactionRowMobile = memo(function TransactionRowMobile({
  tx,
  cat,
  dono,
  onOpen,
}: TransactionRowProps) {
  const compensada = !!tx.compensationId;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(tx)}
        className={`w-full text-left px-4 py-3.5 flex flex-col gap-2 active:bg-surface-alt transition-colors focus-ring cursor-pointer ${
          compensada ? "opacity-65" : ""
        }`}
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <CategoryTile
              icon={cat?.icon}
              colorKey={cat?.colorKey}
              size="sm"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                <span
                  className={`font-semibold text-sm truncate ${
                    compensada ? `text-text-secondary ${RISCADO}` : "text-text-primary"
                  }`}
                >
                  {tx.description}
                </span>
                <InstallmentBadge transaction={tx} />
                {selo(compensada)}
              </div>
              {tx.note && (
                <div className="text-[11px] text-text-disabled truncate">
                  {tx.note}
                </div>
              )}
            </div>
          </div>

          {cat ? (
            <CategoryChip
              name={cat.name}
              icon={cat.icon}
              colorKey={cat.colorKey}
              size="sm"
              className="shrink-0 max-w-[40%]"
            />
          ) : (
            <span className="shrink-0 text-caption font-semibold px-2 py-0.5 rounded-chip bg-warning-soft border border-warning/30 text-warning">
              Sem categoria
            </span>
          )}
        </div>

        <div className="flex items-baseline justify-between gap-3 pl-10">
          <div className="flex items-center gap-1.5 min-w-0 text-caption text-text-secondary tnum">
            {dono && (
              <UserAvatar size="xs" name={dono.name} avatarUrl={dono.avatarUrl} aria-label={dono.name} />
            )}
            <span className="truncate">
              {formatDate(tx.date)}{" "}
              <span aria-hidden="true">·</span>{" "}
              {tx.accountName || "Principal"}
            </span>
          </div>
          <span
            className={`font-display font-bold text-sm shrink-0 tnum ${
              tx.type === "INCOME" ? "text-income" : "text-expense"
            } ${compensada ? RISCADO : ""}`}
          >
            {tx.type === "INCOME" ? "+ " : "- "}
            <Money value={tx.amount} />
          </span>
        </div>
      </button>
    </li>
  );
});

/** A linha da tabela, no desktop. */
export const TransactionRowDesktop = memo(function TransactionRowDesktop({
  tx,
  cat,
  dono,
  onOpen,
}: TransactionRowProps) {
  const compensada = !!tx.compensationId;

  function aoTeclar(e: KeyboardEvent<HTMLTableRowElement>) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(tx);
    }
  }

  return (
    <tr
      tabIndex={0}
      onClick={() => onOpen(tx)}
      onKeyDown={aoTeclar}
      className={`hover:bg-surface-alt/60 transition-colors cursor-pointer focus-ring ${
        compensada ? "opacity-65" : ""
      }`}
    >
      <td className="py-3.5 px-6 max-w-0">
        <div className="flex items-center gap-3">
          <CategoryTile
            icon={cat?.icon}
            colorKey={cat?.colorKey}
            size="sm"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <span
                className={`font-semibold text-xs md:text-sm truncate ${
                  compensada
                    ? `text-text-secondary ${RISCADO}`
                    : "text-text-primary"
                }`}
              >
                {tx.description}
              </span>
              <InstallmentBadge transaction={tx} />
              {selo(compensada)}
            </div>
            {tx.note && (
              <div className="text-[11px] text-text-disabled truncate">
                {tx.note}
              </div>
            )}
          </div>
        </div>
      </td>

      <td className="py-3.5 px-6 whitespace-nowrap">
        {cat ? (
          <CategoryChip
            name={cat.name}
            icon={cat.icon}
            colorKey={cat.colorKey}
          />
        ) : (
          <span className="text-caption font-semibold px-2.5 py-1 rounded-chip bg-warning-soft border border-warning/30 text-warning">
            Sem categoria
          </span>
        )}
      </td>

      <td className="py-3.5 px-6 text-text-secondary text-caption whitespace-nowrap tnum">
        {formatDate(tx.date)}
      </td>

      <td className="py-3.5 px-6 text-text-secondary text-caption max-w-[140px]">
        <span className="flex items-center gap-1.5 min-w-0">
          {dono && (
            <UserAvatar size="xs" name={dono.name} avatarUrl={dono.avatarUrl} aria-label={dono.name} />
          )}
          <span className="truncate">{tx.accountName || "Principal"}</span>
        </span>
      </td>

      <td
        className={`py-3.5 px-6 text-right font-display font-bold text-xs md:text-sm whitespace-nowrap tnum ${
          tx.type === "INCOME" ? "text-income" : "text-expense"
        } ${compensada ? RISCADO : ""}`}
      >
        {tx.type === "INCOME" ? "+ " : "- "}
        <Money value={tx.amount} />
      </td>
    </tr>
  );
});
