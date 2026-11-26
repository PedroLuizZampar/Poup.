import type {
  ProjectionDTO,
  ProjectionGroupDTO,
  ProjectionItemDTO,
  ProjectionSideDTO,
} from "@poup/shared";
import { normalizeDescription } from "../../lib/categorization";
import { chaveDaRecorrencia, detectarRecorrencias, type LinhaRecorrente } from "./deteccao";

/**
 * Quanto o proximo mes deve entrar e sair, por competencia — a mesma regua do
 * painel: a compra no cartao pesa no mes em que se comprou, e cada parcela no
 * seu mes.
 *
 * Tres fontes, sem contar nada duas vezes:
 *
 * 1. O que se repete (salario, assinatura, conta): a media da recorrencia, ou
 *    o valor ja lancado no mes, quando ja veio.
 * 2. As parcelas: as ja lancadas no mes e as que o cartao preve.
 * 3. O resto, por categoria: a media dos ultimos meses fechados. O que ja foi
 *    lancado no mes so substitui a media quando passa dela — ate la, o lancado
 *    e parte do que a media ja estimava.
 *
 * As despesas saem em dois lados, como no relatorio:
 *
 * - Fixas: as categorias que a pessoa marcou como fixas, e as parcelas, que ja
 *   sao compromisso seja qual for a categoria — pelas tres fontes acima.
 * - Variaveis: o resto, so pela media de cada categoria nos mesmos meses de
 *   base. Recorrencia ali nao faz sentido: o mercado da semana nao e uma conta
 *   com dia certo.
 */

export interface LinhaDaProjecao extends LinhaRecorrente {
  type: "INCOME" | "EXPENSE";
  /** A competencia: no cartao, o mes da compra (mais um por parcela); no resto, a data. */
  competence: Date;
  categoryName: string | null;
  /** Fixa ou variavel, como a pessoa marcou a categoria. Nulo sem categoria. */
  categoryKind: "FIXED" | "VARIABLE" | null;
  installmentIndex: number | null;
  installmentTotal: number | null;
}

/** Parcela que o cartao ja cobra no mes mas que o banco ainda nao mandou. */
export interface ParcelaFutura {
  description: string;
  amount: number;
  installmentIndex: number;
  installmentTotal: number;
}

/** Quantos meses fechados a media por categoria olha. */
export const MESES_DA_MEDIA = 3;

const arredondar = (v: number) => Math.round(v * 100) / 100;

function chaveDoMes(data: Date): string {
  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, "0")}`;
}

function deslocar(data: Date, meses: number): string {
  return chaveDoMes(new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth() + meses, 1)));
}

export function proximoMes(agora: Date): string {
  return deslocar(agora, 1);
}

/** Os meses fechados imediatamente antes do mes de `agora`, do mais antigo. */
export function mesesDeBase(agora: Date, quantos = MESES_DA_MEDIA): string[] {
  return Array.from({ length: quantos }, (_, i) => deslocar(agora, i - quantos));
}

const ehParcela = (l: LinhaDaProjecao) => (l.installmentTotal ?? 0) > 1;

function chaveDaLinha(l: LinhaDaProjecao): string | null {
  const nome = normalizeDescription(l.description);
  return nome ? chaveDaRecorrencia(l.accountId, nome) : null;
}

function grupo(kind: ProjectionGroupDTO["kind"], itens: ProjectionItemDTO[]): ProjectionGroupDTO | null {
  const items = itens.filter((i) => i.amount > 0).sort((a, b) => b.amount - a.amount);
  if (items.length === 0) return null;
  return { kind, total: arredondar(items.reduce((s, i) => s + i.amount, 0)), items };
}

function montarLado(
  linhas: LinhaDaProjecao[],
  parcelasPrevistas: ParcelaFutura[],
  mes: string,
  base: string[],
  mesesComDado: number,
  agora: Date,
  /** Falso no lado variavel: ali tudo vai pela media. */
  comRecorrencias = true
): ProjectionSideDTO {
  const doMes = (l: LinhaDaProjecao) => chaveDoMes(l.competence) === mes;
  const soma = (ls: LinhaDaProjecao[]) => arredondar(ls.reduce((s, l) => s + l.amount, 0));

  // 1. Recorrentes.
  const avulsas = linhas.filter((l) => !ehParcela(l));
  const recorrencias = comRecorrencias ? detectarRecorrencias(avulsas, agora) : [];
  const chavesRecorrentes = new Set(recorrencias.map((r) => r.key));

  const recorrentes = recorrencias.map((r): ProjectionItemDTO => {
    const lancado = soma(avulsas.filter((l) => doMes(l) && chaveDaLinha(l) === r.key));
    return {
      key: `rec:${r.key}`,
      label: r.description,
      categoryId: r.categoryId,
      categoryName: avulsas.find((l) => l.categoryId === r.categoryId)?.categoryName ?? null,
      amount: lancado > 0 ? lancado : r.averageAmount,
      postedAmount: lancado,
      estimatedAmount: r.averageAmount,
      note: `todo dia ${r.lastDate.getUTCDate()}`,
    };
  });

  // 2. Parcelas.
  const parcelas: ProjectionItemDTO[] = [
    ...linhas
      .filter((l) => ehParcela(l) && doMes(l))
      .map((l) => ({
        key: `parc:${l.id}`,
        label: l.description,
        categoryId: l.categoryId,
        categoryName: l.categoryName,
        amount: l.amount,
        postedAmount: l.amount,
        estimatedAmount: l.amount,
        note: `parcela ${l.installmentIndex}/${l.installmentTotal}`,
      })),
    ...parcelasPrevistas.map((p, i) => {
      // A prevista nao existe como transacao: a categoria vem das parcelas
      // ja lancadas da mesma compra.
      const irma = linhas.find(
        (l) => ehParcela(l) && l.description === p.description && l.installmentTotal === p.installmentTotal
      );
      return {
      key: `prev:${i}:${p.description}`,
      label: p.description,
      categoryId: irma?.categoryId ?? null,
      categoryName: irma?.categoryName ?? null,
      amount: p.amount,
      postedAmount: 0,
      estimatedAmount: p.amount,
      note: `parcela ${p.installmentIndex}/${p.installmentTotal} · prevista`,
      };
    }),
  ];

  // 3. O resto, pela media de cada categoria.
  const porCategoria = new Map<string, { id: string | null; nome: string | null; base: number; lancado: number }>();
  for (const l of avulsas) {
    const chave = chaveDaLinha(l);
    if (chave && chavesRecorrentes.has(chave)) continue;
    const mesDaLinha = chaveDoMes(l.competence);
    const naBase = base.includes(mesDaLinha);
    if (!naBase && mesDaLinha !== mes) continue;

    const id = l.categoryId ?? "__sem__";
    const atual = porCategoria.get(id) ?? { id: l.categoryId, nome: l.categoryName, base: 0, lancado: 0 };
    if (naBase) atual.base += l.amount;
    else atual.lancado += l.amount;
    porCategoria.set(id, atual);
  }

  const medias = [...porCategoria.entries()].map(([id, c]): ProjectionItemDTO => {
    const media = mesesComDado > 0 ? arredondar(c.base / mesesComDado) : 0;
    const lancado = arredondar(c.lancado);
    return {
      key: `var:${id}`,
      label: c.nome ?? "Sem categoria",
      categoryId: c.id,
      categoryName: c.nome,
      amount: Math.max(media, lancado),
      postedAmount: lancado,
      estimatedAmount: media,
      note: null,
    };
  });

  const groups = [
    grupo("RECURRING", recorrentes),
    grupo("INSTALLMENTS", parcelas),
    grupo("AVERAGE", medias),
  ].filter((g): g is ProjectionGroupDTO => g !== null);

  const itens = groups.flatMap((g) => g.items);
  return {
    total: arredondar(groups.reduce((s, g) => s + g.total, 0)),
    postedTotal: arredondar(itens.reduce((s, i) => s + Math.min(i.postedAmount, i.amount), 0)),
    groups,
  };
}

export function montarProjecao(input: {
  linhas: LinhaDaProjecao[];
  parcelasPrevistas: ParcelaFutura[];
  mes: string;
  agora: Date;
}): ProjectionDTO {
  const { linhas, parcelasPrevistas, mes, agora } = input;
  const base = mesesDeBase(agora);

  // A media divide pelos meses que tem extrato: a conta conectada ha um mes
  // nao tem tres meses de gasto, e dividir por tres subestimaria tudo.
  const comDado = new Set(linhas.map((l) => chaveDoMes(l.competence)));
  const mesesComDado = base.filter((m) => comDado.has(m)).length;

  const despesas = linhas.filter((l) => l.type === "EXPENSE");
  const ehFixa = (l: LinhaDaProjecao) => ehParcela(l) || l.categoryKind === "FIXED";

  const income = montarLado(linhas.filter((l) => l.type === "INCOME"), [], mes, base, mesesComDado, agora);
  const fixedExpense = montarLado(despesas.filter(ehFixa), parcelasPrevistas, mes, base, mesesComDado, agora);
  const variableExpense = montarLado(
    despesas.filter((l) => !ehFixa(l)),
    [],
    mes,
    base,
    mesesComDado,
    agora,
    false
  );
  const expenseTotal = arredondar(fixedExpense.total + variableExpense.total);

  return {
    month: mes,
    baseMonths: base.filter((m) => comDado.has(m)),
    income,
    fixedExpense,
    variableExpense,
    expenseTotal,
    balance: arredondar(income.total - expenseTotal),
  };
}
