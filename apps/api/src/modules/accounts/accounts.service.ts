import { prisma } from "../../prisma";
import type { AccountDTO, AccountType } from "@poup/shared";
import { AccountNotFoundError } from "../../lib/errors";
import type { Scope } from "../../lib/scope";

export { AccountNotFoundError };

/**
 * O sync reescreve `name` a cada atualização a partir dos dados da Pluggy, então
 * o nome dado pelo usuário mora numa coluna própria e tem precedência.
 */
export function resolveAccountName(account: { name: string; customName: string | null }): string {
  return account.customName?.trim() || account.name;
}

/**
 * O tipo que vale na tela. Mesma divisao do nome: o sync reescreve `type` a
 * cada atualizacao, entao a escolha do usuario mora em `customType` e ganha.
 *
 * E o unico caminho ate `DEBIT_CARD` — a Pluggy nunca devolve esse tipo.
 */
export function resolveAccountType(account: {
  type: AccountType;
  customType: AccountType | null;
}): AccountType {
  return account.customType ?? account.type;
}

function numeroOuNulo(valor: { toString(): string } | null): number | null {
  return valor == null ? null : Number(valor);
}

export async function listAccounts(scope: Scope): Promise<AccountDTO[]> {
  const accounts = await prisma.account.findMany({
    // Sem seletor de pessoa nesta tela: as contas do espaco vem todas, ou o
    // saldo somado contaria so metade do dinheiro da casa.
    where: { userId: { in: scope.memberIds } },
    include: { item: true },
    orderBy: [{ institutionName: "asc" }, { name: "asc" }],
  });

  return accounts.map((acc) => {
    const institution = acc.institutionName || acc.item?.institutionName || "Outros";
    return {
      id: acc.id,
      name: resolveAccountName(acc),
      originalName: acc.name,
      customName: acc.customName,
      type: resolveAccountType(acc),
      originalType: acc.type,
      customType: acc.customType,
      creditCardDueDay: acc.creditCardDueDay,
      creditCardClosingDay: acc.creditCardClosingDay,
      creditLimit: numeroOuNulo(acc.creditLimit),
      availableCreditLimit: numeroOuNulo(acc.availableCreditLimit),
      customCreditLimit: numeroOuNulo(acc.customCreditLimit),
      balance: Number(acc.balance),
      institution,
      institutionName: institution,
      institutionImageUrl: acc.item?.institutionImageUrl ?? null,
      customImageUrl: acc.item?.customImageUrl ?? null,
      itemId: acc.itemId,
      pluggyAccountId: acc.pluggyAccountId,
      lastSyncedAt: acc.lastSyncedAt?.toISOString() ?? null,
      excludedFromBalance: acc.excludedFromBalance,
    };
  });
}

export interface UpdateAccountInput {
  /** Vazio ou null remove o apelido e volta ao nome vindo do banco. */
  name?: string | null;
  excludedFromBalance?: boolean;
  /** Null volta ao tipo que a Pluggy derivou. */
  customType?: AccountType | null;
  /** Null volta ao limite que a instituicao informa. */
  customCreditLimit?: number | null;
}

/** Os campos que o usuário edita numa conta. Ausente é "não mexa". */
export async function updateAccount(
  scope: Scope,
  id: string,
  input: UpdateAccountInput
): Promise<AccountDTO> {
  // Qualquer membro renomeia qualquer conta do espaco: o apelido descreve a
  // conta para os dois, nao so para quem a conectou.
  const existing = await prisma.account.findFirst({
    where: { id, userId: { in: scope.memberIds } },
  });
  if (!existing) {
    throw new AccountNotFoundError();
  }

  await prisma.account.update({
    where: { id },
    data: {
      ...(input.name !== undefined && { customName: input.name?.trim() || null }),
      ...(input.excludedFromBalance !== undefined && {
        excludedFromBalance: input.excludedFromBalance,
      }),
      ...(input.customType !== undefined && { customType: input.customType }),
      ...(input.customCreditLimit !== undefined && {
        customCreditLimit: input.customCreditLimit,
      }),
    },
  });

  const accounts = await listAccounts(scope);
  return accounts.find((a) => a.id === id)!;
}
