import type { PrismaClient } from "@prisma/client";
import { SystemCategoryKey } from "@prisma/client";

/**
 * As categorias que o app cria e mantém para si.
 *
 * Elas existem por uma razão só: fazer com que `Transaction.categoryId` nunca
 * precise ser nulo. Nulo é um estado que cada consumidor — relatório, orçamento,
 * dashboard, filtro — interpretava do seu jeito; uma linha de verdade em
 * `Category` faz o `groupBy` e o join funcionarem sem ninguém saber que ela é
 * especial. O preço é `systemKey`, que os seletores escondem.
 */
export const SYSTEM_CATEGORY_DEFS = [
  {
    systemKey: SystemCategoryKey.TRANSFER,
    name: "Transferência entre contas",
    icon: "repeat",
    colorKey: "13",
  },
  {
    systemKey: SystemCategoryKey.UNCATEGORIZED,
    name: "Sem categoria",
    icon: "dots",
    colorKey: "13",
  },
  {
    // Some dos totais pela mesma razao que a transferencia — o dinheiro ja foi
    // contado na compra que gerou a fatura —, mas e outra coisa, e a pessoa
    // precisa distinguir as duas na lista. Dai a categoria propria e o indigo,
    // longe do carmim das outras duas.
    systemKey: SystemCategoryKey.BILL_PAYMENT,
    name: "Pagamento de fatura",
    icon: "card",
    colorKey: "9",
  },
] as const;

export type SystemCategoryIds = Record<SystemCategoryKey, string>;

/**
 * Idempotente, e tolerante a quem já tinha uma categoria com o nome reservado:
 * nesse caso adota a linha existente em vez de tentar criar outra e esbarrar no
 * unique (householdId, name).
 */
export async function ensureSystemCategories(
  client: Pick<PrismaClient, "category">,
  householdId: string
): Promise<SystemCategoryIds> {
  const ids = {} as SystemCategoryIds;

  // As tres leituras juntas: quase sempre as tres existem, e em serie elas eram
  // tres idas ao banco em toda listagem do app.
  const existentes = await Promise.all(
    SYSTEM_CATEGORY_DEFS.map((def) =>
      client.category.findFirst({
        where: { householdId, systemKey: def.systemKey },
        select: { id: true },
      })
    )
  );

  for (const [i, def] of SYSTEM_CATEGORY_DEFS.entries()) {
    const byKey = existentes[i];
    if (byKey) {
      ids[def.systemKey] = byKey.id;
      continue;
    }

    const byName = await client.category.findUnique({
      where: { householdId_name: { householdId, name: def.name } },
      select: { id: true },
    });
    if (byName) {
      const adopted = await client.category.update({
        where: { id: byName.id },
        data: { systemKey: def.systemKey },
        select: { id: true },
      });
      ids[def.systemKey] = adopted.id;
      continue;
    }

    const created = await client.category.create({
      data: {
        householdId,
        name: def.name,
        icon: def.icon,
        colorKey: def.colorKey,
        systemKey: def.systemKey,
      },
      select: { id: true },
    });
    ids[def.systemKey] = created.id;
  }

  return ids;
}
