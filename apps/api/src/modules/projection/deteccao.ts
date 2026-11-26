import { normalizeDescription } from "../../lib/categorization";

/**
 * Achar no extrato o que se repete todo mes: assinatura, mensalidade, conta.
 *
 * O `isRecurring` da transacao era um checkbox que ninguem marcava. Aqui o app
 * propoe, e a pessoa confirma — o mesmo contrato da fila de revisao: o palpite
 * e do app, a decisao e de quem paga.
 *
 * Errar para menos, de novo. Mercado e posto se repetem todo mes tambem, e nao
 * sao assinatura: o que separa as duas coisas aqui e (1) uma cobranca por mes,
 * nao varias; (2) valor parecido; (3) dia parecido.
 */

export interface LinhaRecorrente {
  id: string;
  accountId: string;
  userId: string;
  description: string;
  amount: number;
  date: Date;
  categoryId: string | null;
  isRecurring: boolean;
}

export interface Recorrencia {
  key: string;
  description: string;
  accountId: string;
  userId: string;
  categoryId: string | null;
  averageAmount: number;
  lastAmount: number;
  lastDate: Date;
  nextDate: Date;
  occurrences: number;
  confirmed: boolean;
  transactionIds: string[];
}

/** Meses seguidos que fazem uma cobranca virar suspeita de assinatura. */
export const MESES_MINIMOS = 3;
/** Quanto o valor pode variar em torno da mediana (reajuste, IOF, cambio). */
export const VARIACAO_DO_VALOR = 0.2;
/** Quanto o dia da cobranca pode andar entre um mes e outro. */
export const VARIACAO_DO_DIA = 7;
/** Sem cobranca ha mais que isto, a assinatura foi cancelada. */
export const DIAS_ATE_SUMIR = 45;

const DIA_MS = 24 * 60 * 60 * 1000;

/** O grupo de uma linha: a mesma conta e a mesma descricao normalizada. */
export function chaveDaRecorrencia(accountId: string, descricaoNormalizada: string): string {
  return `${accountId}|${descricaoNormalizada}`;
}

function chaveDoMes(data: Date): number {
  return data.getUTCFullYear() * 12 + data.getUTCMonth();
}

function mediana(valores: number[]): number {
  const ordenados = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 ? ordenados[meio] : (ordenados[meio - 1] + ordenados[meio]) / 2;
}

/** Um mes depois, no mesmo dia — limitado ao fim do mes. */
function mesSeguinte(data: Date): Date {
  const ano = data.getUTCFullYear();
  const mes = data.getUTCMonth() + 1;
  const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes, Math.min(data.getUTCDate(), ultimo)));
}

const arredondar = (v: number) => Math.round(v * 100) / 100;

/**
 * A sequencia de meses seguidos que termina na cobranca mais recente.
 *
 * E a mais recente que interessa: uma assinatura cancelada no ano passado e
 * reassinada ha dois meses tem dois meses de historia, nao quatorze.
 */
function sequenciaFinal(porMes: Map<number, LinhaRecorrente[]>): LinhaRecorrente[][] {
  const meses = [...porMes.keys()].sort((a, b) => a - b);
  const sequencia: LinhaRecorrente[][] = [];
  for (let i = meses.length - 1; i >= 0; i--) {
    if (sequencia.length > 0 && meses[i] !== meses[i + 1] - 1) break;
    sequencia.unshift(porMes.get(meses[i])!);
  }
  return sequencia;
}

export function detectarRecorrencias(linhas: LinhaRecorrente[], agora: Date): Recorrencia[] {
  const grupos = new Map<string, LinhaRecorrente[]>();
  for (const linha of linhas) {
    const nome = normalizeDescription(linha.description);
    if (!nome) continue;
    const key = chaveDaRecorrencia(linha.accountId, nome);
    const grupo = grupos.get(key);
    if (grupo) grupo.push(linha);
    else grupos.set(key, [linha]);
  }

  const resultado: Recorrencia[] = [];

  for (const [key, grupo] of grupos) {
    const porMes = new Map<number, LinhaRecorrente[]>();
    for (const linha of grupo) {
      const mes = chaveDoMes(linha.date);
      const doMes = porMes.get(mes);
      if (doMes) doMes.push(linha);
      else porMes.set(mes, [linha]);
    }

    const sequencia = sequenciaFinal(porMes);
    // Mais de uma cobranca no mesmo mes e o padrao do mercado, nao da
    // assinatura. Um mes so com duas (troca de plano, cobranca em dobro) passa.
    const mesesComVarias = sequencia.filter((m) => m.length > 1).length;
    const cobrancas = sequencia
      .map((m) => m.reduce((a, b) => (b.date > a.date ? b : a)))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    const ultima = cobrancas[cobrancas.length - 1];

    if ((agora.getTime() - ultima.date.getTime()) / DIA_MS > DIAS_ATE_SUMIR) continue;

    const marcada = cobrancas.some((c) => c.isRecurring);

    if (!marcada) {
      if (cobrancas.length < MESES_MINIMOS) continue;
      if (mesesComVarias > 1) continue;

      const centro = mediana(cobrancas.map((c) => c.amount));
      if (cobrancas.some((c) => Math.abs(c.amount - centro) > centro * VARIACAO_DO_VALOR)) continue;

      const dias = cobrancas.map((c) => c.date.getUTCDate());
      if (Math.max(...dias) - Math.min(...dias) > VARIACAO_DO_DIA) continue;
    }

    const recentes = cobrancas.slice(-3);
    resultado.push({
      key,
      description: ultima.description,
      accountId: ultima.accountId,
      userId: ultima.userId,
      categoryId: ultima.categoryId,
      averageAmount: arredondar(recentes.reduce((s, c) => s + c.amount, 0) / recentes.length),
      lastAmount: ultima.amount,
      lastDate: ultima.date,
      nextDate: mesSeguinte(ultima.date),
      occurrences: cobrancas.length,
      confirmed: marcada,
      transactionIds: sequencia.flat().map((l) => l.id),
    });
  }

  return resultado.sort((a, b) => a.nextDate.getTime() - b.nextDate.getTime());
}
