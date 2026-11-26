import { normalizeDescription } from "./normalize";

/**
 * O Pix de um membro do espaco para o outro.
 *
 * Sem isto, o dinheiro que anda entre os dois entra no relatorio do casal como
 * despesa de um **e** receita do outro: um mes em que nenhum real saiu de casa
 * aparece com gasto e renda inflados pelo mesmo valor.
 *
 * O pareamento entre as contas de uma pessoa so decide por valor e data. Aqui
 * isso nao basta — o conjunto de candidatos dobra, e duas transacoes sem
 * relacao, de mesmo valor, no mesmo dia, ficam muito mais provaveis. Por isso a
 * regra exige uma prova a mais, que o extrato brasileiro quase sempre traz: o
 * **nome da outra pessoa** na descricao ("PIX ENVIADO - MARIA S", "PIX RECEBIDO
 * JOAO"). Sem o nome, nao pareia — errar para menos, como no resto do pipeline.
 */

export const JANELA_DO_CASAL_DIAS = 1;
const DIA_MS = 24 * 60 * 60 * 1000;

export interface CandidatoDoCasal {
  id: string;
  userId: string;
  accountType: "CHECKING" | "SAVINGS" | "CREDIT" | "DEBIT_CARD" | "INVESTMENT";
  amount: number;
  type: "INCOME" | "EXPENSE";
  date: Date;
  description: string;
  transferPairId: string | null;
}

export interface Membro {
  id: string;
  name: string;
}

/**
 * As palavras do nome que servem de prova: tres letras ou mais, sem acento.
 * "Ana" serve; "de", "da" e iniciais nao.
 */
export function palavrasDoNome(nome: string): string[] {
  return normalizeDescription(nome)
    .split(" ")
    .filter((p) => p.length >= 3 && !["dos", "das"].includes(p));
}

function citaAlguem(descricao: string, palavras: string[]): boolean {
  if (palavras.length === 0) return false;
  const texto = ` ${normalizeDescription(descricao)} `;
  return palavras.some((p) => texto.includes(` ${p} `));
}

function podeParear(a: CandidatoDoCasal, b: CandidatoDoCasal, nomes: Map<string, string[]>): boolean {
  if (a.userId === b.userId) return false;
  if (a.type === b.type) return false;
  if (a.accountType === "CREDIT" || b.accountType === "CREDIT") return false;
  if (a.transferPairId !== null || b.transferPairId !== null) return false;
  if (a.amount !== b.amount) return false;
  if (Math.abs(a.date.getTime() - b.date.getTime()) > JANELA_DO_CASAL_DIAS * DIA_MS) return false;

  const saida = a.type === "EXPENSE" ? a : b;
  const entrada = a.type === "EXPENSE" ? b : a;
  // Quem mandou cita quem recebeu, ou quem recebeu cita quem mandou.
  return (
    citaAlguem(saida.description, nomes.get(entrada.userId) ?? []) ||
    citaAlguem(entrada.description, nomes.get(saida.userId) ?? [])
  );
}

export function detectarTransferenciasDoCasal(
  candidatos: CandidatoDoCasal[],
  universo: CandidatoDoCasal[],
  membros: Membro[]
): { aId: string; bId: string }[] {
  const nomes = new Map(membros.map((m) => [m.id, palavrasDoNome(m.name)] as const));
  const usados = new Set<string>();
  const pares: { aId: string; bId: string }[] = [];

  for (const candidato of candidatos) {
    if (usados.has(candidato.id)) continue;

    const contrapartes = universo.filter((o) => !usados.has(o.id) && podeParear(candidato, o, nomes));
    if (contrapartes.length === 0) continue;

    const distancia = (o: CandidatoDoCasal) => Math.abs(o.date.getTime() - candidato.date.getTime());
    const menor = Math.min(...contrapartes.map(distancia));
    const maisProximas = contrapartes.filter((o) => distancia(o) === menor);
    // Empate: a informacao nao decide, e este caminho nao pergunta a ninguem.
    if (maisProximas.length !== 1) continue;

    usados.add(candidato.id);
    usados.add(maisProximas[0].id);
    pares.push({ aId: candidato.id, bId: maisProximas[0].id });
  }

  return pares;
}
