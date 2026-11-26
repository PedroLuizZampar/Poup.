import { randomUUID } from "node:crypto";
import { Prisma, SuggestionSource, SuggestionStatus, SystemCategoryKey } from "@prisma/client";
import { prisma } from "../../prisma";
import {
  buildHistoryIndex,
  detectTransferPairs,
  detectarTransferenciasDoCasal,
  suggestCategory,
  TRANSFER_WINDOW_DAYS,
  type SuggestionContext,
  type TransferCandidate,
} from "../../lib/categorization";
import { ensureSystemCategories } from "../../lib/systemCategories";
import { buscarEmLotes, emLotes, LOTE } from "../../lib/lotes";
import type { Scope } from "../../lib/scope";
import { TransactionNotFoundError } from "../../lib/errors";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ProcessResult {
  /** Transações que entraram em "Transferência entre contas" (as duas pontas). */
  transfers: number;
  /** Transações que entraram na fila **com** uma categoria sugerida. */
  suggested: number;
  /** Transações que entraram na fila sem palpite nenhum (`source: NONE`). */
  withoutGuess: number;
}

/**
 * O que acontece com uma transação recém-importada.
 *
 * A ordem importa: transferência interna é decidida ANTES de qualquer palpite,
 * porque uma transferência não é um gasto e não deve consumir a atenção do
 * usuário na fila de revisão. O que sobra vai para a oculta correspondente ao
 * tipo — nenhuma transação sai daqui sem categoria — e só então recebe (ou não)
 * uma sugestão pendente.
 *
 * As linhas que entram aqui são sempre de quem sincronizou — sincronizar é do
 * dono da conexão —, então o que **pertence** ao usuário continua filtrado por
 * `scope.userId`. Do espaço vêm as categorias e o histórico que alimenta o
 * palpite: quem entra hoje aproveita o que o parceiro já ensinou.
 */
export async function processNewTransactions(
  scope: Scope,
  transactionIds: string[]
): Promise<ProcessResult> {
  if (transactionIds.length === 0) {
    return { transfers: 0, suggested: 0, withoutGuess: 0 };
  }

  const userId = scope.userId;
  const systemIds = await ensureSystemCategories(prisma, scope.householdId);
  const systemIdSet = new Set(Object.values(systemIds));

  const novas = await buscarEmLotes(transactionIds, (lote) =>
    prisma.transaction.findMany({
      where: { id: { in: lote }, userId },
      select: {
        id: true,
        accountId: true,
        amount: true,
        type: true,
        date: true,
        description: true,
        categoryId: true,
        transferPairId: true,
        account: { select: { type: true } },
      },
    })
  );

  if (novas.length === 0) {
    return { transfers: 0, suggested: 0, withoutGuess: 0 };
  }

  // 1. Universo do pareamento: a outra ponta pode ter entrado num sync
  //    anterior, então a janela de datas manda, não o lote.
  //
  //    O universo é o de **uma** pessoa. Somar os membros aqui alargaria o
  //    conjunto de candidatos de uma regra que decide só por valor e data — duas
  //    transações sem relação, de mesmo valor, na mesma janela de três dias,
  //    passariam a poder casar. O Pix entre os dois tem caminho próprio,
  //    `parearTransferenciasDoCasal`, que exige uma prova a mais: o nome da
  //    outra pessoa na descrição.
  const datas = novas.map((t) => t.date.getTime());
  const universo = await prisma.transaction.findMany({
    where: {
      userId,
      date: {
        gte: new Date(Math.min(...datas) - TRANSFER_WINDOW_DAYS * DAY_MS),
        lte: new Date(Math.max(...datas) + TRANSFER_WINDOW_DAYS * DAY_MS),
      },
    },
    select: {
      id: true,
      accountId: true,
      amount: true,
      type: true,
      date: true,
      transferPairId: true,
      account: { select: { type: true } },
    },
  });

  const toCandidate = (row: {
    id: string;
    accountId: string;
    amount: Prisma.Decimal;
    type: "INCOME" | "EXPENSE";
    date: Date;
    transferPairId: string | null;
    account: { type: "CHECKING" | "SAVINGS" | "CREDIT" | "DEBIT_CARD" | "INVESTMENT" };
  }): TransferCandidate => ({
    id: row.id,
    accountId: row.accountId,
    accountType: row.account.type,
    amount: Number(row.amount),
    type: row.type,
    date: row.date,
    transferPairId: row.transferPairId,
  });

  const pares = detectTransferPairs(
    novas.map(toCandidate),
    universo.map(toCandidate)
  );

  // Cada par ganha o próprio `transferPairId`, então não há um `updateMany` só
  // que resolva todos. Mas eles podem viajar juntos: um `$transaction` manda o
  // lote inteiro numa ida ao banco, enquanto um `await` por par custava um
  // ida-e-volta cada. Num primeiro sync, onde os pares saem às centenas, era a
  // diferença entre segundos e dezenas de segundos.
  const emTransferencia = new Set<string>();
  const marcacoes = pares.map((par) => {
    emTransferencia.add(par.aId);
    emTransferencia.add(par.bId);
    return prisma.transaction.updateMany({
      where: { id: { in: [par.aId, par.bId] }, userId },
      data: {
        categoryId: systemIds[SystemCategoryKey.TRANSFER],
        transferPairId: randomUUID(),
      },
    });
  });

  for (const lote of emLotes(marcacoes, LOTE)) {
    await prisma.$transaction(lote);
  }

  // A outra ponta pode ter entrado num sync anterior — e o sync roda este
  // pipeline uma vez por conexão, então "anterior" inclui a conexão de cima do
  // mesmo sync. Nesse caso ela já tinha ganhado uma sugestão pendente, que
  // agora não vale mais: a transação está categorizada como transferência, e a
  // fila ficaria pedindo categoria para algo que já tem uma. Apagar (em vez de
  // marcar DISMISSED) mantém a regra de que pendente é sinônimo de sem
  // categoria, e deixa a sugestão voltar se o par for desfeito.
  if (emTransferencia.size > 0) {
    await prisma.categorySuggestion.deleteMany({
      where: {
        userId,
        transactionId: { in: Array.from(emTransferencia) },
        status: "PENDING",
      },
    });
  }

  // 2. O resto cai em "Sem categoria" — mas só o que ainda não tem categoria
  //    nenhuma. O pipeline preenche vazio; ele não desfaz decisão. Sem esse
  //    filtro, chamá-lo duas vezes sobre os mesmos ids arrancaria as
  //    transferências recém-pareadas de volta para "Sem categoria".
  const semDecisao = novas.filter(
    (t) => !emTransferencia.has(t.id) && t.categoryId === null
  );

  for (const lote of emLotes(semDecisao.map((t) => t.id))) {
    await prisma.transaction.updateMany({
      where: { id: { in: lote }, userId },
      data: { categoryId: systemIds[SystemCategoryKey.UNCATEGORIZED] },
    });
  }

  // 3. Índice de histórico, construído uma vez para o lote inteiro.
  const ctx = await buildSuggestionContext(scope, systemIdSet, novas.map((t) => t.id));

  // 4. Sugestões — uma por transação sem categoria, **inclusive as sem palpite**.
  //
  //    A linha sem palpite (`source: NONE`, `categoryId: null`) parece
  //    desperdício até você olhar de onde a fila de revisão tira o que mostrar:
  //    ela lê esta tabela. Sem a linha, a transação que nenhuma fonte adivinhou
  //    sumia do contador, da notificação e de `/revisao` — justo a que mais
  //    precisa de alguém decidindo. E é a maioria em conta nova, onde não há
  //    histórico e só a tabela de palavras-chave responde.
  //
  //    `skipDuplicates` cobre a transação que já foi julgada num sync anterior:
  //    uma sugestão por transação, e pular é definitivo.
  const palpites = semDecisao.map((tx) => ({
    tx,
    palpite: suggestCategory({ description: tx.description }, ctx),
  }));

  const sugestoes = palpites.map(({ tx, palpite }) => ({
    userId,
    transactionId: tx.id,
    categoryId: palpite?.categoryId ?? null,
    source: (palpite?.source ?? "NONE") as SuggestionSource,
    confidence: palpite?.confidence ?? 0,
  }));

  for (const lote of emLotes(sugestoes)) {
    await prisma.categorySuggestion.createMany({ data: lote, skipDuplicates: true });
  }

  // Contagem sobre o palpite, não sobre o retorno do `createMany`: o que a
  // notificação quer dizer é quantas o app adivinhou, e `skipDuplicates` faz o
  // count devolver zero para uma transação que já estava na fila desde antes.
  const suggested = palpites.filter(({ palpite }) => palpite !== null).length;

  return {
    transfers: emTransferencia.size,
    suggested,
    withoutGuess: semDecisao.length - suggested,
  };
}

/** Quanto para tras o pareamento do casal revisita a cada sync. */
const JANELA_DO_CASAL_REVISITA_DIAS = 60;

/**
 * Reconhece o dinheiro que andou de um membro do espaco para o outro e marca as
 * duas pontas como transferencia.
 *
 * Roda depois do pipeline das novas, e sobre uma janela, e nao so sobre o lote:
 * as duas pontas moram em conexoes de pessoas diferentes, sincronizadas em
 * momentos diferentes — o Pix que a Ana mandou hoje so encontra a outra ponta
 * quando o Bento sincronizar, talvez amanha.
 *
 * So toca no que ninguem decidiu: linha sem categoria ou em "Sem categoria".
 * Uma ponta que alguem ja categorizou a mao fica como esta — este caminho nao
 * pede confirmacao, e desfazer a decisao de outra pessoa sem perguntar seria
 * pior que contar o Pix duas vezes. Ver `detectarTransferenciasDoCasal` para a
 * prova que a regra exige alem de valor e data.
 */
export async function parearTransferenciasDoCasal(scope: Scope, agora: Date = new Date()): Promise<number> {
  if (scope.memberIds.length < 2) return 0;

  const systemIds = await ensureSystemCategories(prisma, scope.householdId);
  const semCategoria = systemIds[SystemCategoryKey.UNCATEGORIZED];
  const desde = new Date(agora.getTime() - JANELA_DO_CASAL_REVISITA_DIAS * DAY_MS);

  const [linhas, membros] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId: { in: scope.memberIds },
        date: { gte: desde },
        transferPairId: null,
        compensationId: null,
        OR: [{ categoryId: null }, { categoryId: semCategoria }],
        account: { type: { not: "CREDIT" } },
      },
      select: {
        id: true,
        userId: true,
        amount: true,
        type: true,
        date: true,
        description: true,
        transferPairId: true,
        account: { select: { type: true } },
      },
    }),
    prisma.user.findMany({
      where: { id: { in: scope.memberIds } },
      select: { id: true, name: true },
    }),
  ]);

  const candidatos = linhas.map((l) => ({
    id: l.id,
    userId: l.userId,
    accountType: l.account.type,
    amount: Number(l.amount),
    type: l.type,
    date: l.date,
    description: l.description,
    transferPairId: l.transferPairId,
  }));

  // As de quem sincronizou procuram a outra ponta entre as do espaco inteiro.
  const pares = detectarTransferenciasDoCasal(
    candidatos.filter((c) => c.userId === scope.userId),
    candidatos,
    membros
  );
  if (pares.length === 0) return 0;

  const marcacoes = pares.map((par) =>
    prisma.transaction.updateMany({
      // `transferPairId: null` de novo: um sync simultaneo do parceiro pode ter
      // pareado uma das pontas entre a leitura e esta escrita.
      where: { id: { in: [par.aId, par.bId] }, userId: { in: scope.memberIds }, transferPairId: null },
      data: { categoryId: systemIds[SystemCategoryKey.TRANSFER], transferPairId: randomUUID() },
    })
  );
  for (const lote of emLotes(marcacoes, LOTE)) {
    await prisma.$transaction(lote);
  }

  // Mesma regra do pareamento de uma pessoa so: pendente e sinonimo de sem
  // categoria, e as duas pontas agora tem uma.
  const ids = pares.flatMap((p) => [p.aId, p.bId]);
  for (const lote of emLotes(ids)) {
    await prisma.categorySuggestion.deleteMany({
      where: { userId: { in: scope.memberIds }, transactionId: { in: lote }, status: "PENDING" },
    });
  }

  return ids.length;
}

/**
 * O que o motor usa para arriscar um palpite: o histórico já categorizado pelo
 * **espaço** e as categorias que ele pode escolher. As de sistema ficam de fora
 * do histórico — "Sem categoria" não ensina nada, e "Transferência entre contas"
 * ensinaria errado.
 *
 * O histórico soma os dois membros porque a categoria é uma só para os dois:
 * "Zé da Esquina" ensinado por um responde pelo outro, e quem entra hoje já
 * chega aproveitando o que o parceiro categorizou.
 *
 * `excluirTransacoes` tira do histórico as transações que estão sendo julgadas
 * agora: elas ainda não são decisão de ninguém, e deixá-las entrar faria o
 * palpite se apoiar em si mesmo.
 */
async function buildSuggestionContext(
  scope: Scope,
  systemIdSet: Set<string>,
  excluirTransacoes: string[] = []
): Promise<SuggestionContext> {
  const selecionaveis = await prisma.category.findMany({
    where: { householdId: scope.householdId, systemKey: null },
    select: { id: true, name: true },
  });

  const historico = await prisma.transaction.findMany({
    where: {
      userId: { in: scope.memberIds },
      categoryId: { notIn: Array.from(systemIdSet) },
      ...(excluirTransacoes.length > 0 ? { id: { notIn: excluirTransacoes } } : {}),
    },
    select: { description: true, categoryId: true },
  });

  return {
    history: buildHistoryIndex(
      historico.filter(
        (t): t is { description: string; categoryId: string } => t.categoryId !== null
      )
    ),
    categories: selecionaveis,
  };
}

/**
 * Recalcula o palpite de todas as sugestões ainda pendentes.
 *
 * Roda depois de cada lote aprovado na revisão, e é o que faz a tela valer a
 * pena: categorizar dez "IFOOD" ensina o histórico, e o mesmo histórico passa a
 * responder por transações que na rodada anterior ninguém tinha adivinhado. Sem
 * este passo, o que sobrasse na fila continuaria com o palpite (ou a falta
 * dele) calculado no dia da importação.
 *
 * Fica de fora quem teve o palpite recusado à mão (`guessRejected`): devolver
 * ali o palpite que o usuário acabou de desmarcar seria desfazer a decisão dele.
 *
 * A fila que a tela abre é a do espaço, então a reavaliação também é: deixar as
 * pendentes do parceiro de fora daria uma tela em que metade das linhas melhora
 * a cada lote aprovado e a outra metade fica parada no palpite do dia da
 * importação.
 */
export async function reevaluatePendingSuggestions(scope: Scope): Promise<number> {
  const pendentes = await prisma.categorySuggestion.findMany({
    where: {
      userId: { in: scope.memberIds },
      status: SuggestionStatus.PENDING,
      guessRejected: false,
    },
    select: {
      id: true,
      categoryId: true,
      source: true,
      confidence: true,
      transaction: { select: { description: true } },
    },
  });
  if (pendentes.length === 0) return 0;

  const systemIds = await ensureSystemCategories(prisma, scope.householdId);
  const ctx = await buildSuggestionContext(scope, new Set(Object.values(systemIds)));

  const mudancas = pendentes.flatMap((pendente) => {
    const palpite = suggestCategory({ description: pendente.transaction.description }, ctx);
    const categoryId = palpite?.categoryId ?? null;
    const source = (palpite?.source ?? "NONE") as SuggestionSource;
    const confidence = palpite?.confidence ?? 0;

    const igual =
      categoryId === pendente.categoryId &&
      source === pendente.source &&
      confidence === pendente.confidence;

    return igual
      ? []
      : [
          prisma.categorySuggestion.update({
            where: { id: pendente.id },
            data: { categoryId, source, confidence },
          }),
        ];
  });

  if (mudancas.length > 0) {
    await prisma.$transaction(mudancas);
  }

  return mudancas.length;
}

/**
 * Devolve uma transação para a fila de revisão.
 *
 * Marcar "Sem categoria" à mão é dizer "isto ainda não está decidido" — e o
 * lugar de uma decisão pendente é `/revisao`, não uma tela onde ela só reapareça
 * se alguém filtrar. Sem isto, trocar a categoria por "Sem categoria" mudava a
 * linha e mais nada: a transação não voltava para o contador nem para a fila.
 *
 * Entra como `NONE` com `guessRejected`: quem acabou de tirar a categoria à mão
 * não quer que a reavaliação do próximo lote devolva um palpite para o mesmo
 * comerciante. Ela cai na última página da revisão, onde a escolha é manual.
 *
 * A sugestão nasce com o dono da **transação**, e não com quem editou: no
 * espaço conjunto eu posso tirar a categoria de uma linha do parceiro, e a
 * pendência é dele. Gravar o meu id ali faria a dissolução do espaço levar
 * embora a sugestão de uma transação que fica com ele.
 */
export async function reopenPendingSuggestion(
  scope: Scope,
  transactionId: string
): Promise<void> {
  const transacao = await prisma.transaction.findFirst({
    where: { id: transactionId, userId: { in: scope.memberIds } },
    select: { userId: true },
  });
  // Os chamadores já conferiram a posse antes de chegar aqui; se não achou, o
  // certo é estourar e não gravar uma pendência órfã em silêncio.
  if (!transacao) throw new TransactionNotFoundError();

  const pendente = {
    categoryId: null,
    source: SuggestionSource.NONE,
    confidence: 0,
    status: SuggestionStatus.PENDING,
    guessRejected: true,
    resolvedCategoryId: null,
    resolvedAt: null,
  };

  await prisma.categorySuggestion.upsert({
    where: { transactionId },
    create: { userId: transacao.userId, transactionId, ...pendente },
    update: pendente,
  });
}

/**
 * Devolve transacoes a fila de revisao porque o **app** mudou de ideia.
 *
 * Diferente de `reopenPendingSuggestion`, que atende a pessoa tirando a
 * categoria a mao: ali `guessRejected` existe para nao devolver o palpite que
 * ela acabou de recusar. Aqui ninguem recusou nada — foi o app que classificou
 * errado e esta desfazendo —, entao a transacao volta com o melhor palpite que
 * o historico souber dar, que e o que a torna resolvivel em um clique.
 *
 * `upsert`, e nao `createMany`: uma transacao mal classificada pode ja ter uma
 * sugestao RESOLVED de antes, e uma linha resolvida nao aparece na fila.
 *
 * **Recebe o espaco inteiro, e nao um usuario.** Quem chama e
 * `reconhecerPagamentos`, que varre os dois membros: a fatura do cartao de um
 * pode ter sido paga pela conta corrente do outro. Filtrar por um `userId` so
 * fazia o `updateMany` da linha do parceiro casar com zero linhas — a transacao
 * ficava em "Pagamento de fatura", que o relatorio esconde, e sumia dos totais
 * sem erro, sem entrar em fila nenhuma e sem se corrigir no sync seguinte.
 */
export async function enfileirarParaRevisao(
  scope: Scope,
  transactionIds: string[]
): Promise<number> {
  if (transactionIds.length === 0) return 0;

  const systemIds = await ensureSystemCategories(prisma, scope.householdId);

  for (const lote of emLotes(transactionIds)) {
    await prisma.transaction.updateMany({
      where: { id: { in: lote }, userId: { in: scope.memberIds } },
      data: { categoryId: systemIds[SystemCategoryKey.UNCATEGORIZED] },
    });
  }

  const linhas = await buscarEmLotes(transactionIds, (lote) =>
    prisma.transaction.findMany({
      where: { id: { in: lote }, userId: { in: scope.memberIds } },
      // `userId` vem junto porque a sugestao e do dono da transacao, e o lote
      // pode misturar linhas dos dois membros.
      select: { id: true, description: true, userId: true },
    })
  );

  const ctx = await buildSuggestionContext(
    scope,
    new Set(Object.values(systemIds)),
    linhas.map((t) => t.id)
  );

  const upserts = linhas.map((tx) => {
    const palpite = suggestCategory({ description: tx.description }, ctx);
    const pendente = {
      categoryId: palpite?.categoryId ?? null,
      source: (palpite?.source ?? "NONE") as SuggestionSource,
      confidence: palpite?.confidence ?? 0,
      status: SuggestionStatus.PENDING,
      guessRejected: false,
      resolvedCategoryId: null,
      resolvedAt: null,
    };

    return prisma.categorySuggestion.upsert({
      where: { transactionId: tx.id },
      create: { userId: tx.userId, transactionId: tx.id, ...pendente },
      update: pendente,
    });
  });

  for (const lote of emLotes(upserts, LOTE)) {
    await prisma.$transaction(lote);
  }

  return linhas.length;
}
