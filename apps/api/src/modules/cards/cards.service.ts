import { Prisma, SystemCategoryKey } from "@prisma/client";
import type { CreditCardDTO, CreditCardDetailDTO } from "@poup/shared";
import { prisma } from "../../prisma";
import type { Scope } from "../../lib/scope";
import { AccountNotFoundError, BadRequestError } from "../../lib/errors";
import { ensureSystemCategories } from "../../lib/systemCategories";
import { chaveDoMes } from "../../lib/cartao";
import { deslocarMes, DIA_DE_VENCIMENTO_PADRAO } from "../../lib/pluggyMapping";
import { resolveAccountName, resolveAccountType } from "../accounts/accounts.service";
import { formatTransactionDTO, TX_INCLUDE } from "../transactions/transactions.service";
import {
  mesEfetivo,
  prepararCartao,
  preverParcelas,
  situacaoNaFatura,
  type ContaDoCartao,
  type FaturaDaInstituicao,
  type LinhaDoCartao,
  type PagamentoNoCartao,
  type ParcelaPrevista,
  type SituacaoDaParcela,
} from "./montagem";

/** Quantos meses para tras a leitura do cartao olha. */
const MESES_PARA_TRAS = 3;

const numero = (v: Prisma.Decimal | null) => (v == null ? null : Number(v));

type ContaComItem = Prisma.AccountGetPayload<{ include: { item: true } }>;

function paraContaDoCartao(acc: ContaComItem): ContaDoCartao {
  return {
    id: acc.id,
    userId: acc.userId,
    name: resolveAccountName(acc),
    institutionName: acc.institutionName || acc.item?.institutionName || "Outros",
    institutionImageUrl: acc.item?.institutionImageUrl ?? null,
    customImageUrl: acc.item?.customImageUrl ?? null,
    // O dia vem do banco no sync; o padrao so cobre a conta que o usuario
    // rotulou como cartao e da qual o banco nao informa vencimento.
    dueDay: acc.creditCardDueDay ?? DIA_DE_VENCIMENTO_PADRAO,
    closingDay: acc.creditCardClosingDay,
    creditLimit: numero(acc.creditLimit),
    availableCreditLimit: numero(acc.availableCreditLimit),
    customCreditLimit: numero(acc.customCreditLimit),
    minimumPayment: numero(acc.minimumPayment),
    balance: Number(acc.balance),
    lastSyncedAt: acc.lastSyncedAt,
  };
}

/**
 * As categorias que nao pesam na fatura: o pagamento dela (que e a fatura
 * anterior saindo) e a transferencia.
 */
async function categoriasDoSistema(householdId: string) {
  const ids = await ensureSystemCategories(prisma, householdId);
  return {
    pagamento: ids[SystemCategoryKey.BILL_PAYMENT],
    ocultas: [ids[SystemCategoryKey.BILL_PAYMENT], ids[SystemCategoryKey.TRANSFER]],
  };
}

const SELECT_LINHA = {
  accountId: true,
  type: true,
  amount: true,
  date: true,
  billMonth: true,
  pluggyBillId: true,
  purchaseKey: true,
  purchaseDate: true,
  installmentIndex: true,
  installmentTotal: true,
  description: true,
  categoryId: true,
} as const;

function paraLinha(row: {
  type: "INCOME" | "EXPENSE";
  amount: Prisma.Decimal;
  date: Date;
  billMonth: string | null;
  pluggyBillId: string | null;
  purchaseKey: string | null;
  purchaseDate: Date | null;
  installmentIndex: number | null;
  installmentTotal: number | null;
  description: string;
}): LinhaDoCartao {
  return {
    type: row.type,
    amount: Number(row.amount),
    date: row.date,
    billMonth: row.billMonth,
    pluggyBillId: row.pluggyBillId,
    purchaseKey: row.purchaseKey,
    purchaseDate: row.purchaseDate,
    installmentIndex: row.installmentIndex,
    installmentTotal: row.installmentTotal,
    description: row.description,
  };
}

function paraFatura(row: {
  pluggyBillId: string;
  dueDate: Date;
  closingDate: Date | null;
  totalAmount: Prisma.Decimal;
  paidAt: Date | null;
  paidAmount: Prisma.Decimal | null;
}): FaturaDaInstituicao {
  return {
    pluggyBillId: row.pluggyBillId,
    dueDate: row.dueDate,
    closingDate: row.closingDate,
    totalAmount: Number(row.totalAmount),
    paidAt: row.paidAt,
    paidAmount: numero(row.paidAmount),
  };
}

async function contasDeCartao(scope: Scope, accountId?: string): Promise<ContaComItem[]> {
  const contas = await prisma.account.findMany({
    where: { userId: { in: scope.memberIds }, ...(accountId && { id: accountId }) },
    include: { item: true },
    orderBy: [{ institutionName: "asc" }, { name: "asc" }],
  });
  return contas.filter((c) => resolveAccountType(c) === "CREDIT");
}

/**
 * Tudo que a montagem precisa, para varios cartoes de uma vez, a partir de
 * `mesMinimo`. Tres consultas no total, e nao tres por cartao: a tela inicial
 * chama isto a cada abertura.
 *
 * O pagamento de fatura sai das linhas que somam (ele e a fatura anterior
 * saindo, nao desconto desta) mas volta separado: e ele que diz que fatura foi
 * paga quando a Pluggy nao informa.
 */
async function carregar(scope: Scope, contas: ContaComItem[], mesMinimo: string, agora: Date) {
  const ids = contas.map((c) => c.id);
  const { pagamento, ocultas } = await categoriasDoSistema(scope.householdId);
  const [ano, mes] = mesMinimo.split("-").map(Number);
  const dataMinima = new Date(Date.UTC(ano, mes - 2, 1));

  const [linhas, pagamentos, faturas] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        accountId: { in: ids },
        OR: [{ categoryId: null }, { categoryId: { notIn: ocultas } }],
        AND: [
          {
            OR: [
              { billMonth: { gte: mesMinimo } },
              { date: { gte: dataMinima } },
              // A parcela mais alta conhecida de uma compra pode ser antiga e,
              // mesmo assim, prever parcelas que ainda vao cair.
              { installmentTotal: { gt: 1 }, date: { gte: new Date(Date.UTC(ano - 2, mes - 1, 1)) } },
            ],
          },
        ],
      },
      select: SELECT_LINHA,
    }),
    prisma.transaction.findMany({
      where: { accountId: { in: ids }, type: "INCOME", categoryId: pagamento, date: { gte: dataMinima } },
      select: { id: true, accountId: true, date: true, amount: true },
    }),
    prisma.creditCardBill.findMany({
      where: { accountId: { in: ids }, dueDate: { gte: dataMinima } },
      select: {
        accountId: true,
        pluggyBillId: true,
        dueDate: true,
        closingDate: true,
        totalAmount: true,
        paidAt: true,
        paidAmount: true,
      },
    }),
  ]);

  return new Map(
    contas.map((conta) => {
      const doCartao = (r: { accountId: string }) => r.accountId === conta.id;
      const preparado = prepararCartao({
        conta: paraContaDoCartao(conta),
        linhas: linhas.filter(doCartao).map(paraLinha),
        faturas: faturas.filter(doCartao).map(paraFatura),
        pagamentos: pagamentos
          .filter(doCartao)
          .map((p): PagamentoNoCartao => ({ id: p.id, date: p.date, amount: Number(p.amount) })),
        hoje: agora,
      });
      return [conta.id, preparado] as const;
    })
  );
}

/** Os cartoes do espaco, cada um com o limite e as faturas montadas. */
export async function listCards(scope: Scope, agora: Date = new Date()): Promise<CreditCardDTO[]> {
  const contas = await contasDeCartao(scope);
  if (contas.length === 0) return [];

  const preparados = await carregar(scope, contas, deslocarMes(chaveDoMes(agora), -MESES_PARA_TRAS)!, agora);
  return contas.map((c) => preparados.get(c.id)!.card);
}

/**
 * Um cartao e uma fatura dele, com as compras.
 *
 * `month` ausente e a fatura aberta. Qualquer outro mes vale — passado ou
 * futuro —, por isso a janela da consulta desce ate ele.
 */
export async function getCardDetail(
  scope: Scope,
  accountId: string,
  month?: string,
  agora: Date = new Date()
): Promise<CreditCardDetailDTO> {
  if (month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new BadRequestError("Mês inválido. Use o formato AAAA-MM.");
  }

  const [conta] = await contasDeCartao(scope, accountId);
  if (!conta) throw new AccountNotFoundError();

  const padrao = deslocarMes(chaveDoMes(agora), -MESES_PARA_TRAS)!;
  const desde = month && month < padrao ? deslocarMes(month, -1)! : padrao;
  const preparado = (await carregar(scope, [conta], desde, agora)).get(conta.id)!;

  const mes = month ?? preparado.mesAberto;
  const bill = preparado.fatura(mes);

  // As compras da fatura, com tudo que a lista mostra — inclusive o pagamento,
  // que nao soma mas e um lancamento do extrato. A janela e larga de proposito:
  // quem decide em que fatura a linha cai e `mesEfetivo`.
  const [ano, m] = mes.split("-").map(Number);
  const rows = await prisma.transaction.findMany({
    where: {
      accountId: conta.id,
      OR: [
        { billMonth: { gte: deslocarMes(mes, -2)!, lte: deslocarMes(mes, 2)! } },
        { date: { gte: new Date(Date.UTC(ano, m - 4, 1)), lt: new Date(Date.UTC(ano, m + 1, 1)) } },
      ],
    },
    include: TX_INCLUDE,
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });

  // O pagamento aparece na fatura que ele quitou, e nao na do dia em que caiu:
  // pagar em 07/11 a fatura que vence 12/11 lanca o credito ja no periodo de
  // dezembro, mas quem le a fatura de novembro quer ver ali que ela foi paga.
  const mesDaLinha = (r: (typeof rows)[number]) =>
    preparado.mesDoPagamento.get(r.id) ?? mesEfetivo(r, preparado.cal, preparado.mesPorFatura);
  const daFatura = rows.filter((r) => mesDaLinha(r) === mes);

  // O vencimento de cada compra e o da fatura montada, e nao o derivado do dia
  // cadastrado na conta: no Inter a conta fica no padrao (10) e a fatura real
  // vence dia 12. O pagamento nao tem vencimento e continua sem.
  const transactions = daFatura.map((r) => {
    const dto = formatTransactionDTO(r);
    return dto.dueDate ? { ...dto, dueDate: bill.dueDate } : dto;
  });

  return { card: preparado.card, bill, transactions };
}

/**
 * As parcelas de uma compra no cartao, vistas pelas faturas montadas — o mesmo
 * calculo da tela do cartao, para a lista de parcelas nao contradize-la.
 *
 * Devolve, por id, o estado de cada parcela que existe, e as que o cartao preve
 * mas o conector ainda nao mandou (o Inter so manda a parcela quando ela e
 * lancada). Nulo quando a conta nao e cartao.
 */
export async function parcelasNoCartao(
  scope: Scope,
  accountId: string,
  linhas: (Parameters<typeof paraLinha>[0] & { id: string })[],
  agora: Date = new Date()
): Promise<{
  porId: Map<string, SituacaoDaParcela>;
  previstas: (ParcelaPrevista & SituacaoDaParcela)[];
} | null> {
  const [conta] = await contasDeCartao(scope, accountId);
  if (!conta) return null;

  // A janela desce ate a parcela mais antiga, para a fatura dela (e o
  // pagamento que a quitou) estarem na montagem.
  const meses = linhas.map((l) => l.billMonth ?? chaveDoMes(l.date));
  const desde = [...meses, deslocarMes(chaveDoMes(agora), -MESES_PARA_TRAS)!].sort()[0];
  const preparado = (await carregar(scope, [conta], deslocarMes(desde, -1)!, agora)).get(conta.id)!;
  const { cal, mesPorFatura, mesAberto, fatura } = preparado;

  const porId = new Map(
    linhas.map((l) => [l.id, situacaoNaFatura(fatura(mesEfetivo(l, cal, mesPorFatura)))] as const)
  );

  // Como na fatura: so preve para fatura que ainda nao fechou. Depois do
  // fechamento, se a parcela nao veio, o banco nao a cobrou ali.
  const previstas = preverParcelas(linhas.map(paraLinha), cal, mesPorFatura)
    .filter((p) => p.month >= mesAberto)
    .map((p) => ({ ...p, ...situacaoNaFatura(fatura(p.month)) }));

  return { porId, previstas };
}
