import type { CreditBillDTO, CreditCardDTO, InstallmentStatus } from "@poup/shared";
import {
  chaveDoMes,
  competenciaDoCartao,
  diaDeFechamentoEfetivo,
  faturaDoDia,
  fechamentoDaFatura,
  inicioDoDia,
  resumoDoLimite,
} from "../../lib/cartao";
import { deslocarMes, vencimentoDaFatura } from "../../lib/pluggyMapping";

/**
 * A fatura e o cartao, montados a partir do que esta no banco — sem banco.
 *
 * Separado do servico para que a parte que decide (qual fatura esta aberta,
 * quanto ela soma, o que e "fechada", o que foi pago) tenha teste sem mock de
 * Prisma.
 */

export interface ContaDoCartao {
  id: string;
  userId: string;
  name: string;
  institutionName: string;
  institutionImageUrl: string | null;
  customImageUrl: string | null;
  dueDay: number;
  closingDay: number | null;
  creditLimit: number | null;
  availableCreditLimit: number | null;
  customCreditLimit: number | null;
  minimumPayment: number | null;
  balance: number;
  lastSyncedAt: Date | null;
}

/** Uma transacao do cartao, so com o que a soma precisa. */
export interface LinhaDoCartao {
  type: "INCOME" | "EXPENSE";
  amount: number;
  date: Date;
  billMonth: string | null;
  /** A fatura a que a instituicao vinculou a linha. Nulo enquanto aberta. */
  pluggyBillId?: string | null;
  purchaseKey?: string | null;
  /** A data da compra, quando o conector manda: a base da competencia. */
  purchaseDate?: Date | null;
  installmentIndex?: number | null;
  installmentTotal?: number | null;
  description?: string;
}

/** Um credito de pagamento de fatura lancado no proprio cartao. */
export interface PagamentoNoCartao {
  /** O id da transacao, para a tela saber em que fatura listar o pagamento. */
  id?: string;
  date: Date;
  amount: number;
}

/** A fatura como a instituicao a informou (`CreditCardBill`). */
export interface FaturaDaInstituicao {
  pluggyBillId?: string;
  dueDate: Date;
  closingDate: Date | null;
  totalAmount: number;
  paidAt: Date | null;
  paidAmount: number | null;
}

export interface Calendario {
  diaFechamento: number;
  diaVencimento: number;
  estimado: boolean;
}

/**
 * O calendario do cartao.
 *
 * A fatura que a instituicao informou e fato: o dia em que ela de fato fechou e
 * venceu vence o que esta cadastrado na conta. Sem isso o Inter — que nao manda
 * `creditData` — ficava com o vencimento padrao (10) e um fechamento estimado
 * (3), quando as faturas reais fecham dia 5 e vencem dia 12: a fatura "aberta"
 * do app nao era a do banco nos dias entre um e outro.
 */
export function calendarioDe(
  conta: Pick<ContaDoCartao, "dueDay" | "closingDay">,
  faturas: FaturaDaInstituicao[] = []
): Calendario {
  const maisRecente = [...faturas]
    .filter((f) => f.closingDate)
    .sort((a, b) => b.dueDate.getTime() - a.dueDate.getTime())[0];

  if (maisRecente) {
    return {
      diaFechamento: maisRecente.closingDate!.getUTCDate(),
      diaVencimento: maisRecente.dueDate.getUTCDate(),
      estimado: false,
    };
  }

  const { dia, estimado } = diaDeFechamentoEfetivo(conta.closingDay, conta.dueDay);
  return { diaFechamento: dia, diaVencimento: conta.dueDay, estimado };
}

/**
 * Em que fatura a linha pesa, nesta ordem:
 *
 * 1. A fatura a que a instituicao vinculou a linha (`pluggyBillId`) — fato. O
 *    `billMonth` gravado vem do `billForecastDate` do conector, e no Inter ele
 *    discorda da fatura real: o Claude de 12/10 vinculado a fatura que vence em
 *    12/11 chegava com previsao de outubro.
 * 2. O `billMonth` gravado.
 * 3. O calendario, para linha importada antes de o app conhecer o cartao.
 */
export function mesEfetivo(
  linha: Pick<LinhaDoCartao, "billMonth" | "date" | "pluggyBillId">,
  cal: Calendario,
  mesPorFatura?: Map<string, string>
): string {
  const daFatura = linha.pluggyBillId ? mesPorFatura?.get(linha.pluggyBillId) : undefined;
  return daFatura ?? linha.billMonth ?? faturaDoDia(linha.date, cal.diaFechamento, cal.diaVencimento);
}

export interface ParcelaPrevista {
  description: string;
  amount: number;
  installmentIndex: number;
  installmentTotal: number;
  /** A fatura em que a parcela cai. */
  month: string;
  /** O mes em que ela conta no painel: o da compra, mais uma por parcela. */
  competenceMonth: string;
}

/**
 * As parcelas que ainda nao chegaram.
 *
 * Alguns conectores (o Inter, nos dados reais) so mandam a parcela quando ela e
 * lancada: de uma compra em 3x, a 3/3 nao existe no app ate a fatura dela
 * fechar. O banco, porem, ja a conta na fatura aberta e no limite. Sem prever,
 * a fatura de dezembro aparecia com R$ 133,99 enquanto o banco mostrava
 * R$ 333,99 — a diferenca era exatamente a 3/3 de R$ 200.
 *
 * A previsao parte da maior parcela conhecida de cada compra e anda um mes por
 * parcela que falta, com o mesmo valor.
 */
export function preverParcelas(
  linhas: LinhaDoCartao[],
  cal: Calendario,
  mesPorFatura?: Map<string, string>
): ParcelaPrevista[] {
  const maiorPorCompra = new Map<string, LinhaDoCartao>();

  for (const linha of linhas) {
    const total = linha.installmentTotal ?? 0;
    const indice = linha.installmentIndex ?? 0;
    if (linha.type !== "EXPENSE" || total < 2 || indice < 1) continue;

    const chave =
      linha.purchaseKey ?? `${(linha.description ?? "").toLowerCase()}|${linha.amount}|${total}`;
    const atual = maiorPorCompra.get(chave);
    if (!atual || (atual.installmentIndex ?? 0) < indice) maiorPorCompra.set(chave, linha);
  }

  const previstas: ParcelaPrevista[] = [];
  for (const maior of maiorPorCompra.values()) {
    const indice = maior.installmentIndex!;
    const total = maior.installmentTotal!;
    const mesDaMaior = mesEfetivo(maior, cal, mesPorFatura);
    for (let k = indice + 1; k <= total; k++) {
      previstas.push({
        description: maior.description ?? "",
        amount: maior.amount,
        installmentIndex: k,
        installmentTotal: total,
        month: deslocarMes(mesDaMaior, k - indice)!,
        competenceMonth: chaveDoMes(
          competenciaDoCartao({
            date: maior.date,
            purchaseDate: maior.purchaseDate,
            installmentIndex: k,
            installmentTotal: total,
          })
        ),
      });
    }
  }
  return previstas;
}

/**
 * Compra soma, credito abate. O credito que entra no cartao e estorno ou
 * devolucao — o pagamento da fatura ja foi filtrado antes de chegar aqui, pela
 * categoria, e contaria a fatura anterior como desconto desta.
 */
function somar(linhas: LinhaDoCartao[], previstas: ParcelaPrevista[] = []): number {
  return arredondar(
    linhas.reduce((soma, l) => soma + (l.type === "EXPENSE" ? l.amount : -l.amount), 0) +
      previstas.reduce((soma, p) => soma + p.amount, 0)
  );
}

function arredondar(valor: number): number {
  return Math.round(valor * 100) / 100;
}

/** Folga para "pagou a fatura": centavos de arredondamento entre os dois lados. */
const FOLGA_DO_PAGAMENTO = 1;

interface Pagamentos {
  /** Quanto os creditos do extrato pagaram desta fatura, no todo ou em parte. */
  pago: number;
  /** O pagamento que completou o valor. Nulo enquanto falta. */
  quitadaEm: Date | null;
}

export interface FaturaAPagar {
  mes: string;
  fechamento: Date;
  vencimento: Date;
  /** A soma das linhas (e das parcelas previstas). */
  bruto: number;
  /** O total que a instituicao informou; nulo ou zero quando nao informou. */
  informado: number | null;
  /** A instituicao ja disse que foi paga. */
  pagaPelaInstituicao: boolean;
  aberta: boolean;
}

/**
 * Que fatura cada pagamento lancado no cartao quitou.
 *
 * A Pluggy so informa o pagamento de algumas faturas — nos dados reais, a de
 * novembro veio com `paidAt` e a de outubro nao, embora as duas estivessem
 * pagas. Era o "as vezes reconhece, as vezes nao". O credito do pagamento,
 * porem, esta no extrato do cartao, e o app ja o reconhece como pagamento de
 * fatura.
 *
 * Cada pagamento vai para a fatura mais antiga ainda nao quitada que vence no
 * dia dele ou depois. E o que separa o pagamento adiantado (03/10, antes do
 * fechamento de 05/10, quitando a fatura que vence 12/10) do pagamento normal
 * da fatura anterior (07/11, depois do fechamento de 05/11, quitando a que
 * vence 12/11 — e nao a de dezembro).
 *
 * A fatura **aberta** tambem recebe pagamento: pagar antes do fechamento e
 * comum, e sem isso a de dezembro, paga em 26/11, seguia como a pagar. Antes
 * dela, porem, o pagamento cobre a fatura vencida que ainda nao tem pagamento
 * nenhum — atrasado quita divida, e so depois adianta.
 */
export function alocarPagamentos(
  faturas: FaturaAPagar[],
  pagamentos: PagamentoNoCartao[]
): { porMes: Map<string, Pagamentos>; mesDoPagamento: Map<string, string> } {
  const ordenadas = [...faturas].sort((a, b) => a.mes.localeCompare(b.mes));
  const porMes = new Map<string, Pagamentos>();
  const antecipado = new Map<string, number>();
  // Em que fatura cada pagamento entrou — inclusive o parcial, que nao quita
  // sozinho mas e daquela fatura.
  const mesDoPagamento = new Map<string, string>();

  const temValor = (f: FaturaAPagar) => f.bruto > 0 || (f.informado ?? 0) > 0;
  const quitada = (f: FaturaAPagar) => !!porMes.get(f.mes)?.quitadaEm;

  for (const pagamento of [...pagamentos].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    const dia = inicioDoDia(pagamento.date).getTime();
    let alvo = ordenadas.find((f) => !quitada(f) && temValor(f) && f.vencimento.getTime() >= dia);

    if (alvo?.aberta) {
      const anterior = ordenadas.filter((f) => f.mes < alvo!.mes && temValor(f)).pop();
      if (anterior && !quitada(anterior) && !anterior.pagaPelaInstituicao) alvo = anterior;
    }
    if (!alvo) continue;

    if (pagamento.id) mesDoPagamento.set(pagamento.id, alvo.mes);
    const pago = arredondar((porMes.get(alvo.mes)?.pago ?? 0) + pagamento.amount);
    const antesDeFechar = dia < alvo.fechamento.getTime();
    if (antesDeFechar) {
      antecipado.set(alvo.mes, arredondar((antecipado.get(alvo.mes) ?? 0) + pagamento.amount));
    }

    const devido = valorDevido(alvo, antecipado.get(alvo.mes) ?? 0, antesDeFechar);
    porMes.set(alvo.mes, {
      pago,
      quitadaEm: pago >= devido - FOLGA_DO_PAGAMENTO ? pagamento.date : null,
    });
  }
  return { porMes, mesDoPagamento };
}

/**
 * Contra que valor o pagamento se compara.
 *
 * O total que o banco informa ao fechar ja vem **sem** o que foi pago antes: a
 * fatura de outubro, paga em 03/10, fechou em 05/10 com total zero. Comparar o
 * adiantado com esse total daria por quitada a fatura que recebeu compra depois
 * do pagamento. Por isso o adiantado se mede contra a soma das linhas — e o
 * pagamento seguinte tambem, quando o total informado e essa soma menos ele.
 */
function valorDevido(f: FaturaAPagar, antecipado: number, antesDeFechar: boolean): number {
  const informado = f.informado ?? 0;
  if (!(informado > 0)) return f.bruto;
  if (antesDeFechar) return Math.max(f.bruto, informado);
  const jaDescontado =
    antecipado > 0 && Math.abs(f.bruto - antecipado - informado) <= FOLGA_DO_PAGAMENTO;
  return jaDescontado ? f.bruto : informado;
}

export interface FaturaMontada extends CreditBillDTO {
  projectedInstallments: ParcelaPrevista[];
}

export function montarFatura(input: {
  mes: string;
  cal: Calendario;
  /** So as linhas desta fatura. */
  linhas: LinhaDoCartao[];
  previstas?: ParcelaPrevista[];
  daInstituicao: FaturaDaInstituicao | undefined;
  /** O que os creditos do extrato pagaram desta fatura. */
  pagamentos?: Pagamentos;
  mesAberto: string;
  hoje: Date;
}): FaturaMontada {
  const { mes, cal, linhas, daInstituicao, pagamentos, mesAberto, hoje } = input;
  const previstas = input.previstas ?? [];

  const fechamento =
    daInstituicao?.closingDate ?? fechamentoDaFatura(mes, cal.diaFechamento, cal.diaVencimento)!;
  const vencimento = vencimentoDaFatura(mes, cal.diaVencimento)!;

  const paidAt = daInstituicao?.paidAt ?? pagamentos?.quitadaEm ?? null;

  // Paga antes de fechar tambem e paga. Se entrar compra depois, o pago deixa
  // de cobrir o valor e ela volta a ficar aberta, so com a diferenca a pagar.
  let status: CreditBillDTO["status"];
  if (mes > mesAberto) status = "FUTURE";
  else if (paidAt) status = "PAID";
  else if (mes === mesAberto) status = "OPEN";
  else status = inicioDoDia(hoje).getTime() <= vencimento.getTime() ? "CLOSED" : "PAST";

  // Depois do fechamento o banco sabe o total exato — inclusive o que o app
  // nunca importou (encargos, IOF, compras de antes da conexao). Antes dele, o
  // numero da instituicao e o da fatura passada, e a soma das linhas e o que ha.
  const usaInstituicao =
    daInstituicao !== undefined && status !== "OPEN" && status !== "FUTURE" && daInstituicao.totalAmount > 0;

  const amount = usaInstituicao ? daInstituicao.totalAmount : somar(linhas, previstas);
  // O total do banco ja desconta o adiantado; descontar de novo o parcial
  // faria a fatura parecer menor do que e.
  const paidAmount = daInstituicao?.paidAt
    ? daInstituicao.paidAmount
    : pagamentos && (paidAt || !usaInstituicao)
      ? pagamentos.pago
      : null;

  return {
    month: mes,
    closingDate: fechamento.toISOString(),
    dueDate: vencimento.toISOString(),
    amount,
    amountSource: usaInstituicao ? "INSTITUTION" : "TRANSACTIONS",
    status,
    paidAt: paidAt?.toISOString() ?? null,
    paidAmount,
    remaining: paidAt ? 0 : Math.max(0, arredondar(amount - (paidAmount ?? 0))),
    transactionCount: linhas.length,
    projectedInstallments: usaInstituicao ? [] : previstas,
  };
}

/** Quantas faturas futuras a tela mostra, no maximo. */
export const FATURAS_FUTURAS = 12;

/**
 * Tudo o que se sabe do cartao, montado uma vez: o calendario, a fatura de
 * cada mes e o resumo. `fatura(mes)` serve qualquer mes, para a tela de
 * detalhe.
 */
export function prepararCartao(input: {
  conta: ContaDoCartao;
  linhas: LinhaDoCartao[];
  faturas: FaturaDaInstituicao[];
  pagamentos?: PagamentoNoCartao[];
  hoje: Date;
}) {
  const { conta, linhas, faturas, hoje } = input;
  const cal = calendarioDe(conta, faturas);
  const mesAberto = faturaDoDia(inicioDoDia(hoje), cal.diaFechamento, cal.diaVencimento);

  const mesPorFatura = new Map(
    faturas
      .filter((f): f is FaturaDaInstituicao & { pluggyBillId: string } => !!f.pluggyBillId)
      .map((f) => [f.pluggyBillId, chaveDoMes(f.dueDate)] as const)
  );

  const porMes = new Map<string, LinhaDoCartao[]>();
  for (const linha of linhas) {
    const mes = mesEfetivo(linha, cal, mesPorFatura);
    const grupo = porMes.get(mes);
    if (grupo) grupo.push(linha);
    else porMes.set(mes, [linha]);
  }

  // Parcela prevista so para fatura que ainda nao fechou: depois do
  // fechamento, se ela nao veio, o banco nao a cobrou ali.
  const previstasPorMes = new Map<string, ParcelaPrevista[]>();
  for (const prevista of preverParcelas(linhas, cal, mesPorFatura)) {
    if (prevista.month < mesAberto) continue;
    const grupo = previstasPorMes.get(prevista.month);
    if (grupo) grupo.push(prevista);
    else previstasPorMes.set(prevista.month, [prevista]);
  }

  const daInstituicao = new Map(faturas.map((f) => [chaveDoMes(f.dueDate), f] as const));

  const mesesAPagar = [...new Set([...porMes.keys(), ...daInstituicao.keys(), mesAberto])].filter(
    (m) => m <= mesAberto
  );
  const { porMes: pagamentosPorMes, mesDoPagamento } = alocarPagamentos(
    mesesAPagar.map((mes) => {
      const inst = daInstituicao.get(mes);
      return {
        mes,
        fechamento:
          inst?.closingDate ?? fechamentoDaFatura(mes, cal.diaFechamento, cal.diaVencimento)!,
        vencimento: vencimentoDaFatura(mes, cal.diaVencimento)!,
        bruto: somar(porMes.get(mes) ?? [], previstasPorMes.get(mes)),
        // Antes do fechamento o numero do banco nao e o total desta fatura.
        informado: mes < mesAberto ? (inst?.totalAmount ?? null) : null,
        pagaPelaInstituicao: !!inst?.paidAt,
        aberta: mes === mesAberto,
      };
    }),
    input.pagamentos ?? []
  );

  const fatura = (mes: string) =>
    montarFatura({
      mes,
      cal,
      linhas: porMes.get(mes) ?? [],
      previstas: previstasPorMes.get(mes),
      daInstituicao: daInstituicao.get(mes),
      pagamentos: pagamentosPorMes.get(mes),
      mesAberto,
      hoje,
    });

  const openBill = fatura(mesAberto);

  const anterior = fatura(deslocarMes(mesAberto, -1)!);
  const closedBill = anterior.status === "CLOSED" ? anterior : null;

  const upcoming = [...new Set([...porMes.keys(), ...previstasPorMes.keys()])]
    .filter((mes) => mes > mesAberto)
    .sort()
    .slice(0, FATURAS_FUTURAS)
    .map(fatura)
    .filter((f) => f.amount > 0);

  const committedTotal = arredondar(
    (closedBill?.remaining ?? 0) +
      openBill.remaining +
      upcoming.reduce((soma, f) => soma + f.remaining, 0)
  );

  const limite = resumoDoLimite({
    creditLimit: conta.creditLimit,
    availableCreditLimit: conta.availableCreditLimit,
    customCreditLimit: conta.customCreditLimit,
    saldoDaInstituicao: conta.balance,
    comprometido: committedTotal,
  });

  const card: CreditCardDTO = {
    accountId: conta.id,
    name: conta.name,
    institutionName: conta.institutionName,
    institutionImageUrl: conta.institutionImageUrl,
    customImageUrl: conta.customImageUrl,
    ownerUserId: conta.userId,
    dueDay: cal.diaVencimento,
    closingDay: cal.diaFechamento,
    closingDayEstimated: cal.estimado,
    limit: limite && {
      total: limite.total,
      used: limite.usado,
      available: limite.disponivel,
      percentage: limite.percentual,
      limitSource: limite.fonteDoLimite,
      usageSource: limite.fonteDoUso,
    },
    institutionBalance: conta.balance,
    minimumPayment: conta.minimumPayment,
    openBill,
    closedBill,
    upcoming,
    committedTotal,
    lastSyncedAt: conta.lastSyncedAt?.toISOString() ?? null,
  };

  return { cal, mesAberto, mesPorFatura, mesDoPagamento, fatura, card };
}

export function montarCartao(input: Parameters<typeof prepararCartao>[0]): CreditCardDTO {
  return prepararCartao(input).card;
}

/** O que a lista de parcelas diz de uma parcela: o estado, o vencimento e o pagamento. */
export interface SituacaoDaParcela {
  status: InstallmentStatus;
  /** O vencimento da fatura em que ela cai, ja no dia util. */
  dueDate: string;
  paidAt: string | null;
}

/**
 * A parcela vista pela fatura montada em que ela cai — a mesma que a tela do
 * cartao mostra.
 *
 * Nao pela `CreditCardBill` crua: no Inter ela chega sem `paidAt`, e o
 * pagamento so aparece quando a montagem casa o credito com a fatura. A lista
 * de parcelas que lia a fatura crua dava "venceu" para parcela de fatura paga,
 * e o vencimento pelo dia padrao (10) da conta em vez do dia real (12).
 */
export function situacaoNaFatura(
  bill: Pick<CreditBillDTO, "status" | "dueDate" | "paidAt">
): SituacaoDaParcela {
  const { dueDate } = bill;
  switch (bill.status) {
    case "PAID":
      return { status: "PAID", dueDate, paidAt: bill.paidAt };
    case "PAST":
      return { status: "OVERDUE", dueDate, paidAt: null };
    case "OPEN":
    case "CLOSED":
      return { status: "OPEN", dueDate, paidAt: null };
    default:
      return { status: "FORECAST", dueDate, paidAt: null };
  }
}
