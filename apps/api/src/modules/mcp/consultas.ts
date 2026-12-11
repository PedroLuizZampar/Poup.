import { Prisma, SystemCategoryKey, TransactionType } from "@prisma/client";
import { prisma } from "../../prisma";
import { ownerIds, type Scope } from "../../lib/scope";
import { ensureSystemCategories } from "../../lib/systemCategories";
import { normalizeDescription } from "../../lib/categorization";
import { detectarRecorrencias } from "../projection/deteccao";

/**
 * Consultas que so o MCP faz.
 *
 * O resto das ferramentas reaproveita os servicos das telas — e de proposito:
 * o numero que o Claude ve tem de ser o mesmo que a pessoa ve no app. Aqui
 * moram so as perguntas que nenhuma tela faz ("onde eu mais gasto, por
 * estabelecimento?"), e elas seguem a mesma regua dos totais do painel:
 * competencia em vez de data, e fora transferencia, pagamento de fatura e
 * compra compensada por estorno.
 */

const DIA_MS = 24 * 60 * 60 * 1000;

const arredondar = (v: number) => Math.round(v * 100) / 100;

/** "YYYY-MM-DD" de uma data, em UTC, como as datas sao gravadas. */
export function dia(data: Date): string {
  return data.toISOString().slice(0, 10);
}

/** O primeiro dia do mes de "YYYY-MM", em UTC. */
export function inicioDoMes(mes: string): Date {
  const [ano, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(ano, m - 1, 1));
}

/** O primeiro dia do mes seguinte a "YYYY-MM", em UTC — o limite aberto. */
export function fimDoMes(mes: string): Date {
  const [ano, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(ano, m, 1));
}

/** "YYYY-MM" de uma data, em UTC. */
export function chaveDoMes(data: Date): string {
  return data.toISOString().slice(0, 7);
}

/** As categorias que nao sao gasto nem receita: transferencia e pagamento de fatura. */
async function categoriasOcultas(householdId: string): Promise<string[]> {
  const ids = await ensureSystemCategories(prisma, householdId);
  return [ids[SystemCategoryKey.TRANSFER], ids[SystemCategoryKey.BILL_PAYMENT]];
}

// ---------------------------------------------------------------------------
// Gastos por estabelecimento
// ---------------------------------------------------------------------------

export interface LinhaDeGasto {
  description: string;
  amount: number;
  date: Date;
  categoryName: string | null;
}

export interface GastoPorEstabelecimento {
  estabelecimento: string;
  total: number;
  quantidade: number;
  ticketMedio: number;
  /** Fatia do total do periodo, em %. */
  percentual: number;
  primeiraData: string;
  ultimaData: string;
  categorias: string[];
  /** Algumas descricoes cruas que cairam no grupo, para conferencia. */
  exemplos: string[];
}

/**
 * A chave de agrupamento: as duas primeiras palavras da descricao normalizada.
 *
 * A `merchantKey` da categorizacao usa tres, e para ela e o certo — errar para
 * menos, ali, e nao sugerir. Aqui a terceira palavra costuma ser a cidade
 * ("ifood ifd sao" contra "ifood ifd barueri"), e o que se quer e o oposto:
 * juntar o mesmo lugar, por mais que o extrato o escreva diferente.
 */
export function chaveDoEstabelecimento(descricao: string): string {
  const normalizada = normalizeDescription(descricao);
  if (normalizada) return normalizada.split(" ").slice(0, 2).join(" ");
  return descricao.trim().toLowerCase();
}

/**
 * Agrupa por comerciante, e nao pela descricao crua: "IFOOD *IFD SAO PAULO" e
 * "IFOOD *IFD BARUERI" sao o mesmo lugar.
 */
export function agruparPorEstabelecimento(linhas: LinhaDeGasto[]): GastoPorEstabelecimento[] {
  const totalGeral = linhas.reduce((s, l) => s + l.amount, 0);

  const grupos = new Map<
    string,
    { linhas: LinhaDeGasto[]; descricoes: Map<string, number>; categorias: Map<string, number> }
  >();

  for (const linha of linhas) {
    const chave = chaveDoEstabelecimento(linha.description);
    let grupo = grupos.get(chave);
    if (!grupo) {
      grupo = { linhas: [], descricoes: new Map(), categorias: new Map() };
      grupos.set(chave, grupo);
    }
    grupo.linhas.push(linha);
    grupo.descricoes.set(linha.description, (grupo.descricoes.get(linha.description) ?? 0) + 1);
    if (linha.categoryName) {
      grupo.categorias.set(linha.categoryName, (grupo.categorias.get(linha.categoryName) ?? 0) + 1);
    }
  }

  const porFrequencia = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);

  return [...grupos.values()]
    .map((g) => {
      const total = arredondar(g.linhas.reduce((s, l) => s + l.amount, 0));
      const datas = g.linhas.map((l) => l.date.getTime());
      const descricoes = porFrequencia(g.descricoes);
      return {
        // A descricao mais frequente do grupo e o nome mais reconhecivel.
        estabelecimento: descricoes[0],
        total,
        quantidade: g.linhas.length,
        ticketMedio: arredondar(total / g.linhas.length),
        percentual: totalGeral > 0 ? arredondar((total / totalGeral) * 100) : 0,
        primeiraData: dia(new Date(Math.min(...datas))),
        ultimaData: dia(new Date(Math.max(...datas))),
        categorias: porFrequencia(g.categorias).slice(0, 3),
        exemplos: descricoes.slice(0, 3),
      };
    })
    .sort((a, b) => b.total - a.total);
}

export interface FiltroDeGastos {
  /** Inicio inclusivo e fim exclusivo, sobre a competencia. */
  inicio: Date;
  fim: Date;
  owner?: string;
  categoryId?: string;
  accountId?: string;
  tipo: "EXPENSE" | "INCOME";
}

export async function gastosPorEstabelecimento(scope: Scope, filtro: FiltroDeGastos) {
  const ocultas = await categoriasOcultas(scope.householdId);

  const rows = await prisma.transaction.findMany({
    where: {
      userId: { in: ownerIds(scope, filtro.owner) },
      type: filtro.tipo as TransactionType,
      compensationId: null,
      competenceDate: { gte: filtro.inicio, lt: filtro.fim },
      ...(filtro.accountId && { accountId: filtro.accountId }),
      AND: [
        filtro.categoryId
          ? { categoryId: filtro.categoryId }
          : { OR: [{ categoryId: null }, { categoryId: { notIn: ocultas } }] },
      ],
    },
    select: { description: true, amount: true, date: true, category: { select: { name: true } } },
  });

  const linhas = rows.map((r) => ({
    description: r.description,
    amount: Number(r.amount),
    date: r.date,
    categoryName: r.category?.name ?? null,
  }));

  return {
    total: arredondar(linhas.reduce((s, l) => s + l.amount, 0)),
    quantidade: linhas.length,
    estabelecimentos: agruparPorEstabelecimento(linhas),
  };
}

// ---------------------------------------------------------------------------
// Parcelamentos em aberto
// ---------------------------------------------------------------------------

export interface LinhaDeParcela {
  purchaseKey: string;
  description: string;
  amount: number;
  installmentIndex: number;
  installmentTotal: number;
  competenceDate: Date;
  purchaseDate: Date | null;
  date: Date;
  accountName: string;
  categoryName: string | null;
}

export interface ParcelamentoEmAberto {
  descricao: string;
  conta: string;
  categoria: string | null;
  dataDaCompra: string;
  valorDaParcela: number;
  totalDeParcelas: number;
  /** A maior parcela que o banco ja mandou. */
  ultimaParcelaConhecida: number;
  /** Parcelas com competencia a partir deste mes, lancadas ou ainda nao. */
  parcelasRestantes: number;
  valorRestante: number;
  valorTotalDaCompra: number;
  /** "YYYY-MM" da ultima parcela. */
  terminaEm: string;
}

function somarMeses(data: Date, meses: number): Date {
  return new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth() + meses, 1));
}

/**
 * As compras parceladas que ainda vao pesar.
 *
 * Restante = as parcelas ja lancadas com competencia deste mes em diante, mais
 * as que o banco ainda nao mandou (alguns conectores so mandam a parcela quando
 * ela e lancada na fatura). As que faltam valem o mesmo que a ultima conhecida.
 */
export function resumirParcelamentos(linhas: LinhaDeParcela[], agora: Date): ParcelamentoEmAberto[] {
  const inicioDesteMes = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), 1));
  const grupos = new Map<string, LinhaDeParcela[]>();
  for (const l of linhas) {
    const g = grupos.get(l.purchaseKey);
    if (g) g.push(l);
    else grupos.set(l.purchaseKey, [l]);
  }

  const resultado: ParcelamentoEmAberto[] = [];
  for (const grupo of grupos.values()) {
    const maior = grupo.reduce((a, b) => (b.installmentIndex > a.installmentIndex ? b : a));
    const total = maior.installmentTotal;
    const faltamChegar = Math.max(0, total - maior.installmentIndex);

    const lancadasFuturas = grupo.filter((l) => l.competenceDate >= inicioDesteMes);
    const parcelasRestantes = lancadasFuturas.length + faltamChegar;
    if (parcelasRestantes === 0) continue;

    const valorRestante =
      lancadasFuturas.reduce((s, l) => s + l.amount, 0) + faltamChegar * maior.amount;

    resultado.push({
      descricao: maior.description,
      conta: maior.accountName,
      categoria: maior.categoryName,
      dataDaCompra: dia(maior.purchaseDate ?? maior.date),
      valorDaParcela: arredondar(maior.amount),
      totalDeParcelas: total,
      ultimaParcelaConhecida: maior.installmentIndex,
      parcelasRestantes,
      valorRestante: arredondar(valorRestante),
      valorTotalDaCompra: arredondar(maior.amount * total),
      terminaEm: chaveDoMes(somarMeses(maior.competenceDate, faltamChegar)),
    });
  }

  return resultado.sort((a, b) => b.valorRestante - a.valorRestante);
}

export async function parcelamentosEmAberto(scope: Scope, owner?: string, agora: Date = new Date()) {
  const rows = await prisma.transaction.findMany({
    where: {
      userId: { in: ownerIds(scope, owner) },
      type: "EXPENSE",
      compensationId: null,
      purchaseKey: { not: null },
      installmentTotal: { gt: 1 },
      installmentIndex: { not: null },
      // Uma compra em 24x de dois anos atras ainda pode estar correndo.
      date: { gte: new Date(Date.UTC(agora.getUTCFullYear() - 3, agora.getUTCMonth(), 1)) },
    },
    select: {
      purchaseKey: true,
      description: true,
      amount: true,
      installmentIndex: true,
      installmentTotal: true,
      competenceDate: true,
      purchaseDate: true,
      date: true,
      account: { select: { name: true, customName: true } },
      category: { select: { name: true } },
    },
  });

  const parcelamentos = resumirParcelamentos(
    rows.map((r) => ({
      purchaseKey: r.purchaseKey!,
      description: r.description,
      amount: Number(r.amount),
      installmentIndex: r.installmentIndex!,
      installmentTotal: r.installmentTotal!,
      competenceDate: r.competenceDate,
      purchaseDate: r.purchaseDate,
      date: r.date,
      accountName: r.account.customName?.trim() || r.account.name,
      categoryName: r.category?.name ?? null,
    })),
    agora
  );

  // Quanto sai por mes daqui em diante, so de parcela: o "teto" que os
  // parcelamentos ja assumidos impoem aos proximos meses.
  const porMes = new Map<string, number>();
  for (const p of parcelamentos) {
    const fim = inicioDoMes(p.terminaEm);
    for (let i = 0; i < p.parcelasRestantes; i++) {
      const mes = chaveDoMes(somarMeses(fim, -i));
      porMes.set(mes, (porMes.get(mes) ?? 0) + p.valorDaParcela);
    }
  }

  return {
    quantidade: parcelamentos.length,
    valorRestanteTotal: arredondar(parcelamentos.reduce((s, p) => s + p.valorRestante, 0)),
    compromissoPorMes: [...porMes.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([mes, valor]) => ({ mes, valor: arredondar(valor) })),
    parcelamentos,
  };
}

// ---------------------------------------------------------------------------
// Recorrencias (assinaturas, contas, salario)
// ---------------------------------------------------------------------------

/** Um ano e um pouco: o bastante para ver reajuste de assinatura. */
const MESES_DE_HISTORICO = 13;

export async function recorrencias(scope: Scope, owner?: string, agora: Date = new Date()) {
  const ocultas = await categoriasOcultas(scope.householdId);
  const desde = new Date(
    Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth() - MESES_DE_HISTORICO, 1)
  );

  const rows = await prisma.transaction.findMany({
    where: {
      userId: { in: ownerIds(scope, owner) },
      compensationId: null,
      date: { gte: desde },
      // Parcela se repete todo mes, mas nao e assinatura: tem fim marcado.
      OR: [{ installmentTotal: null }, { installmentTotal: { lte: 1 } }],
      AND: [{ OR: [{ categoryId: null }, { categoryId: { notIn: ocultas } }] }],
    },
    select: {
      id: true,
      accountId: true,
      userId: true,
      type: true,
      description: true,
      amount: true,
      date: true,
      categoryId: true,
      isRecurring: true,
      account: { select: { name: true, customName: true } },
      category: { select: { name: true, kind: true } },
    },
  });

  const contaPorId = new Map(
    rows.map((r) => [r.accountId, r.account.customName?.trim() || r.account.name] as const)
  );
  const categoriaPorId = new Map(
    rows.filter((r) => r.categoryId).map((r) => [r.categoryId!, r.category] as const)
  );

  const detectar = (tipo: "INCOME" | "EXPENSE") =>
    detectarRecorrencias(
      rows
        .filter((r) => r.type === tipo)
        .map((r) => ({
          id: r.id,
          accountId: r.accountId,
          userId: r.userId,
          description: r.description,
          amount: Number(r.amount),
          date: r.date,
          categoryId: r.categoryId,
          isRecurring: r.isRecurring,
        })),
      agora
    ).map((r) => ({
      descricao: r.description,
      conta: contaPorId.get(r.accountId) ?? null,
      categoria: r.categoryId ? categoriaPorId.get(r.categoryId)?.name ?? null : null,
      categoriaFixa: r.categoryId ? categoriaPorId.get(r.categoryId)?.kind === "FIXED" : false,
      valorMedio: r.averageAmount,
      ultimoValor: r.lastAmount,
      ultimaCobranca: dia(r.lastDate),
      proximaPrevista: dia(r.nextDate),
      ocorrencias: r.occurrences,
      /** Marcada como recorrente pela pessoa, e nao so detectada. */
      confirmada: r.confirmed,
      diasDesdeAUltima: Math.floor((agora.getTime() - r.lastDate.getTime()) / DIA_MS),
    }));

  const despesas = detectar("EXPENSE").sort((a, b) => b.valorMedio - a.valorMedio);
  const receitas = detectar("INCOME").sort((a, b) => b.valorMedio - a.valorMedio);

  return {
    criterio:
      "Mesma conta e mesma descrição, uma cobrança por mês, por pelo menos 3 meses seguidos, " +
      "valor dentro de ±20% e dia dentro de ±7 dias; some depois de 45 dias sem cobrança.",
    totalMensalDespesas: arredondar(despesas.reduce((s, r) => s + r.valorMedio, 0)),
    totalMensalReceitas: arredondar(receitas.reduce((s, r) => s + r.valorMedio, 0)),
    despesas,
    receitas,
  };
}

// ---------------------------------------------------------------------------
// Evolucao por categoria
// ---------------------------------------------------------------------------

interface LinhaMesCategoria {
  month: string;
  categoryId: string | null;
  total: Prisma.Decimal;
  n: bigint;
}

/** Os `quantos` meses terminando em `ate` ("YYYY-MM"), do mais antigo ao mais novo. */
export function mesesAte(ate: string, quantos: number): string[] {
  const fim = inicioDoMes(ate);
  const meses: string[] = [];
  for (let i = quantos - 1; i >= 0; i--) meses.push(chaveDoMes(somarMeses(fim, -i)));
  return meses;
}

/**
 * Despesa de cada categoria, mes a mes. E a pergunta "o que cresceu?", que o
 * resumo de um periodo so nao responde: ele soma tudo numa coluna.
 */
export async function evolucaoPorCategoria(
  scope: Scope,
  opcoes: { ate: string; meses: number; owner?: string; tipo: "EXPENSE" | "INCOME" }
) {
  const meses = mesesAte(opcoes.ate, opcoes.meses);
  const donos = ownerIds(scope, opcoes.owner);
  const ocultas = await categoriasOcultas(scope.householdId);
  const inicio = inicioDoMes(meses[0]);
  const fim = fimDoMes(meses[meses.length - 1]);

  const rows = await prisma.$queryRaw<LinhaMesCategoria[]>`
    SELECT to_char(date_trunc('month', "competenceDate" AT TIME ZONE 'UTC'), 'YYYY-MM') AS month,
           "categoryId",
           SUM("amount") AS total,
           COUNT(*) AS n
    FROM "Transaction"
    WHERE "userId" IN (${Prisma.join(donos)})
      AND "type"::text = ${opcoes.tipo}
      AND "competenceDate" >= ${inicio}
      AND "competenceDate" < ${fim}
      AND ("categoryId" IS NULL OR "categoryId" NOT IN (${Prisma.join(ocultas)}))
      AND "compensationId" IS NULL
    GROUP BY 1, 2
  `;

  const categorias = await prisma.category.findMany({
    where: { householdId: scope.householdId },
    select: { id: true, name: true, kind: true },
  });
  const categoriaPorId = new Map(categorias.map((c) => [c.id, c]));

  const porCategoria = new Map<string, { porMes: Record<string, number>; quantidade: number }>();
  const totalPorMes: Record<string, number> = Object.fromEntries(meses.map((m) => [m, 0]));

  for (const row of rows) {
    const chave = row.categoryId ?? "";
    let entrada = porCategoria.get(chave);
    if (!entrada) {
      entrada = { porMes: Object.fromEntries(meses.map((m) => [m, 0])), quantidade: 0 };
      porCategoria.set(chave, entrada);
    }
    const valor = arredondar(Number(row.total));
    entrada.porMes[row.month] = valor;
    entrada.quantidade += Number(row.n);
    totalPorMes[row.month] = arredondar((totalPorMes[row.month] ?? 0) + valor);
  }

  const linhas = [...porCategoria.entries()].map(([id, e]) => {
    const categoria = categoriaPorId.get(id);
    const valores = meses.map((m) => e.porMes[m]);
    const total = arredondar(valores.reduce((s, v) => s + v, 0));
    const metade = Math.floor(meses.length / 2);
    const antes = valores.slice(0, metade);
    const depois = valores.slice(metade);
    const media = (vs: number[]) => (vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : 0);
    return {
      categoriaId: id || null,
      categoria: categoria?.name ?? "Sem categoria",
      tipoDeGasto: categoria?.kind === "FIXED" ? "fixa" : "variavel",
      total,
      mediaMensal: arredondar(total / meses.length),
      /** Media da segunda metade da janela contra a da primeira, em %. */
      variacaoPercentual:
        metade > 0 && media(antes) > 0
          ? arredondar(((media(depois) - media(antes)) / media(antes)) * 100)
          : null,
      quantidade: e.quantidade,
      porMes: e.porMes,
    };
  });

  return {
    meses,
    totalPorMes,
    categorias: linhas.sort((a, b) => b.total - a.total),
  };
}

// ---------------------------------------------------------------------------
// Membros
// ---------------------------------------------------------------------------

/** Os membros do espaco, com nome — para traduzir `ownerUserId` em gente. */
export async function membrosDoEspaco(scope: Scope) {
  const membros = await prisma.user.findMany({
    where: { id: { in: scope.memberIds } },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });
  return membros.map((m) => ({ ...m, voce: m.id === scope.userId }));
}

