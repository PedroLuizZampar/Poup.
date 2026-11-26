import { SystemCategoryKey } from "@prisma/client";
import type { ProjectionDTO } from "@poup/shared";
import { prisma } from "../../prisma";
import { ownerIds, type Scope } from "../../lib/scope";
import { BadRequestError } from "../../lib/errors";
import { ensureSystemCategories } from "../../lib/systemCategories";
import { listCards } from "../cards/cards.service";
import { montarProjecao, proximoMes, type ParcelaFutura } from "./projecao";

/** Historico que a deteccao de recorrencias le: um ano e um pouco. */
const MESES_DE_HISTORICO = 13;

/**
 * A projecao de um mes (por padrao, o proximo) para o espaco inteiro, ou para
 * um membro so (`owner`), como o relatorio.
 *
 * Fica de fora o que nao e receita nem gasto — transferencia e pagamento de
 * fatura — e a compra compensada por estorno, como nos totais do painel.
 */
export async function getProjection(
  scope: Scope,
  month?: string,
  agora: Date = new Date(),
  owner?: string
): Promise<ProjectionDTO> {
  if (month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new BadRequestError("Mês inválido. Use o formato AAAA-MM.");
  }
  const mes = month ?? proximoMes(agora);
  const donos = ownerIds(scope, owner);
  const [ano, m] = mes.split("-").map(Number);
  const fimDoMes = new Date(Date.UTC(ano, m, 1));
  const desde = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth() - MESES_DE_HISTORICO, 1));

  const systemIds = await ensureSystemCategories(prisma, scope.householdId);
  const ocultas = [systemIds[SystemCategoryKey.TRANSFER], systemIds[SystemCategoryKey.BILL_PAYMENT]];

  const [rows, cards] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId: { in: donos },
        compensationId: null,
        date: { gte: desde },
        competenceDate: { lt: fimDoMes },
        OR: [{ categoryId: null }, { categoryId: { notIn: ocultas } }],
      },
      select: {
        id: true,
        accountId: true,
        userId: true,
        type: true,
        description: true,
        amount: true,
        date: true,
        competenceDate: true,
        categoryId: true,
        isRecurring: true,
        installmentIndex: true,
        installmentTotal: true,
        category: { select: { name: true, kind: true } },
      },
    }),
    listCards(scope, agora),
  ]);

  // As parcelas que o banco ainda nao mandou, so o cartao sabe prever. Contam
  // no mes delas (o da compra, mais um por parcela), nao no da fatura: e a
  // mesma regua das parcelas ja lancadas.
  const parcelasPrevistas: ParcelaFutura[] = cards
    .filter((card) => donos.includes(card.ownerUserId))
    .flatMap((card) =>
      [card.closedBill, card.openBill, ...card.upcoming]
        .flatMap((f) => f?.projectedInstallments ?? [])
        .filter((p) => p.competenceMonth === mes)
    );

  return montarProjecao({
    linhas: rows.map((r) => ({
      id: r.id,
      accountId: r.accountId,
      userId: r.userId,
      type: r.type,
      description: r.description,
      amount: Number(r.amount),
      date: r.date,
      competence: r.competenceDate,
      categoryId: r.categoryId,
      categoryName: r.category?.name ?? null,
      categoryKind: r.category?.kind ?? null,
      isRecurring: r.isRecurring,
      installmentIndex: r.installmentIndex,
      installmentTotal: r.installmentTotal,
    })),
    parcelasPrevistas,
    mes,
    agora,
  });
}
