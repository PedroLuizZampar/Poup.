import type { Account as PluggyAccount } from "pluggy-sdk";

/**
 * O calendario e o limite de um cartao de credito, em funcoes puras.
 *
 * Toda data de fatura neste arquivo e identificada pelo **mes do vencimento**,
 * "YYYY-MM" — a mesma chave de `Transaction.billMonth`. E o que o banco mostra
 * ("fatura de dezembro") e o que o resto do app ja usa como competencia.
 */

/** Quantos dias antes do vencimento a fatura fecha, quando ninguem informa. */
export const DIAS_ENTRE_FECHAMENTO_E_VENCIMENTO = 7;

/**
 * Anda `delta` meses numa chave "YYYY-MM". Copia da de `pluggyMapping` de
 * proposito: aquele arquivo importa este, e a volta faria um ciclo.
 */
function deslocarMes(chave: string, delta: number): string | null {
  const casa = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(chave);
  if (!casa) return null;
  const movido = new Date(Date.UTC(Number(casa[1]), Number(casa[2]) - 1 + delta, 1));
  return chaveDoMes(movido);
}

/** "YYYY-MM" de uma data, em UTC. */
export function chaveDoMes(data: Date): string {
  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Um dia do mes limitado ao tamanho dele: dia 31 em fevereiro e o dia 28/29. */
function diaNoMes(ano: number, mes0: number, dia: number): Date {
  const ultimo = new Date(Date.UTC(ano, mes0 + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes0, Math.min(dia, ultimo)));
}

function diaValido(dia: number | null | undefined): dia is number {
  return typeof dia === "number" && Number.isInteger(dia) && dia >= 1 && dia <= 31;
}

/**
 * O fechamento fica no mesmo mes do vencimento ou no anterior?
 *
 * Fecha dia 3 e vence dia 10: mesmo mes. Fecha dia 28 e vence dia 5: o
 * fechamento de "a fatura de dezembro" e em 28 de novembro.
 */
function fechaNoMesAnterior(diaFechamento: number, diaVencimento: number): boolean {
  return diaFechamento >= diaVencimento;
}

/**
 * O dia de fechamento que vale para a conta: o informado, ou uma semana antes do
 * vencimento. A semana e o intervalo mais comum entre os emissores brasileiros —
 * e e um palpite, por isso `estimado` vai junto e a tela diz.
 */
export function diaDeFechamentoEfetivo(
  diaFechamento: number | null | undefined,
  diaVencimento: number
): { dia: number; estimado: boolean } {
  if (diaValido(diaFechamento)) return { dia: diaFechamento, estimado: false };
  const bruto = diaVencimento - DIAS_ENTRE_FECHAMENTO_E_VENCIMENTO;
  return { dia: bruto >= 1 ? bruto : bruto + 30, estimado: true };
}

/**
 * O dia de fechamento que o banco informa: o da fatura mais recente; sem ela, o
 * da data que a Pluggy manda para a corrente. Nulo quando nenhum dos dois veio —
 * e ai a tela usa a estimativa de `diaDeFechamentoEfetivo`, sem gravar o palpite.
 */
export function diaDeFechamentoDoBanco(
  pAccount: Pick<PluggyAccount, "creditData">,
  faturaMaisRecente?: { closingDate: Date | null } | null
): number | null {
  const bruta = faturaMaisRecente?.closingDate ?? pAccount?.creditData?.balanceCloseDate;
  if (!bruta) return null;
  const data = bruta instanceof Date ? bruta : new Date(bruta);
  return Number.isNaN(data.getTime()) ? null : data.getUTCDate();
}

/** A data em que fecha a fatura que vence no mes `billMonth`. */
export function fechamentoDaFatura(
  billMonth: string,
  diaFechamento: number,
  diaVencimento: number
): Date | null {
  const mes = fechaNoMesAnterior(diaFechamento, diaVencimento)
    ? deslocarMes(billMonth, -1)
    : billMonth;
  if (!mes) return null;
  const [ano, m] = mes.split("-").map(Number);
  return diaNoMes(ano, m - 1, diaFechamento);
}

/** A data nominal de vencimento da fatura do mes `billMonth`. */
export function vencimentoNominal(billMonth: string, diaVencimento: number): Date | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(billMonth)) return null;
  const [ano, m] = billMonth.split("-").map(Number);
  return diaNoMes(ano, m - 1, diaVencimento);
}

/**
 * Em que fatura cai o que acontece no dia `data` — e, com `data = hoje`, qual
 * fatura esta aberta agora.
 *
 * A compra feita **no** dia do fechamento ja vai para a fatura seguinte: e o
 * que a maioria dos emissores faz, e o lado conservador — a fatura aberta nunca
 * parece menor do que e.
 */
export function faturaDoDia(data: Date, diaFechamento: number, diaVencimento: number): string {
  const mesDaData = chaveDoMes(data);
  // Duas candidatas bastam: a fatura cujo fechamento cai neste mes e a
  // seguinte. A primeira cujo fechamento ainda nao chegou e a resposta.
  const primeira = fechaNoMesAnterior(diaFechamento, diaVencimento)
    ? deslocarMes(mesDaData, 1)!
    : mesDaData;

  for (const candidata of [primeira, deslocarMes(primeira, 1)!]) {
    const fechamento = fechamentoDaFatura(candidata, diaFechamento, diaVencimento)!;
    if (data.getTime() < fechamento.getTime()) return candidata;
  }
  return deslocarMes(primeira, 2)!;
}

/** Hoje, sem hora: o calendario da fatura e de dias, nao de instantes. */
export function inicioDoDia(agora: Date): Date {
  return new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate()));
}

export type FonteDoLimite = "INSTITUTION" | "MANUAL";
export type FonteDoUso = "INSTITUTION" | "BALANCE" | "ESTIMATED";

export interface ResumoDoLimite {
  total: number;
  usado: number;
  disponivel: number;
  /** 0 a 100+, arredondado. Passa de 100 quando o cartao estourou o limite. */
  percentual: number;
  fonteDoLimite: FonteDoLimite;
  /**
   * De onde veio o "usado". Da instituicao, ele ja inclui as parcelas futuras —
   * e o numero que o app do banco mostra. Estimado, e a soma do que o app
   * conhece em faturas ainda nao pagas, e pode ficar abaixo do real se o
   * historico importado for curto.
   */
  fonteDoUso: FonteDoUso;
}

/**
 * O limite como o banco mostra: total, usado, disponivel.
 *
 * O usado **nao** e a fatura atual. A instituicao reserva o limite da compra
 * parcelada inteira no dia da compra, e o disponivel que ela informa ja
 * desconta isso. Por isso, quando ela informa limite e disponivel, o usado vem
 * da diferenca dos dois — e so sem eles o app cai na soma do que conhece.
 *
 * O limite manual muda o total e nao o uso: quem digitou o limite porque o
 * conector nao manda continua tendo o uso que a instituicao reporta, se houver.
 */
export function resumoDoLimite(input: {
  creditLimit: number | null;
  availableCreditLimit: number | null;
  customCreditLimit: number | null;
  /**
   * O saldo do cartao que a instituicao informa (`Account.balance`). Sem
   * disponivel informado, e o melhor numero de uso que ha: no Inter, que nao
   * manda `creditData`, e exatamente o "limite comprometido" do app do banco —
   * ja com a parcela que ainda nao chegou ao app.
   */
  saldoDaInstituicao?: number | null;
  /** O que o app soma de faturas em aberto e futuras, para a estimativa. */
  comprometido: number;
}): ResumoDoLimite | null {
  const { creditLimit, availableCreditLimit, customCreditLimit, comprometido } = input;
  const saldo = input.saldoDaInstituicao ?? null;

  const total = customCreditLimit ?? creditLimit;
  if (total == null || !(total > 0)) return null;

  const usoDaInstituicao =
    creditLimit != null && availableCreditLimit != null
      ? Math.max(0, creditLimit - availableCreditLimit)
      : null;

  // Saldo zero ou negativo nao prova nada (conta recem-criada, credito a
  // favor): ai a estimativa decide.
  const usoDoSaldo = usoDaInstituicao === null && saldo !== null && saldo > 0 ? saldo : null;

  const usado = arredondar(usoDaInstituicao ?? usoDoSaldo ?? Math.max(0, comprometido));

  return {
    total: arredondar(total),
    usado,
    disponivel: arredondar(total - usado),
    percentual: Math.round((usado / total) * 100),
    fonteDoLimite: customCreditLimit != null ? "MANUAL" : "INSTITUTION",
    fonteDoUso: usoDaInstituicao != null ? "INSTITUTION" : usoDoSaldo != null ? "BALANCE" : "ESTIMATED",
  };
}

function arredondar(valor: number): number {
  return Math.round(valor * 100) / 100;
}

/**
 * O mes em que uma transacao de cartao **conta** no painel, nos relatorios e
 * nos orcamentos: o 1o dia do mes da compra.
 *
 * Nao e o mes da fatura de proposito. A fatura ja tem tela propria ("Proximas
 * faturas"); contar a compra de 12/11 em dezembro, so porque caiu depois do
 * fechamento, mostrava despesa num mes que nem comecou e repetia no painel o
 * que a fatura ja exibe.
 *
 * O parcelado anda um mes por parcela a partir do mes da compra: de uma compra
 * em 3x feita em setembro, a 1/3 conta em setembro, a 2/3 em outubro e a 3/3 em
 * novembro — cada mes carrega a sua parte, e nao a compra inteira.
 *
 * A base e `purchaseDate` quando o conector a manda, porque e ela que nao muda
 * entre as parcelas; sem ela, a `date` da linha.
 */
export function competenciaDoCartao(linha: {
  date: Date;
  purchaseDate?: Date | null;
  installmentIndex?: number | null;
  installmentTotal?: number | null;
}): Date {
  const base = linha.purchaseDate ?? linha.date;
  const parcelado = (linha.installmentTotal ?? 0) > 1 && (linha.installmentIndex ?? 0) >= 1;
  const deslocamento = parcelado ? linha.installmentIndex! - 1 : 0;
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + deslocamento, 1));
}
