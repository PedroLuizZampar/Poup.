import type { TransactionDTO } from "@poup/shared";

/** Caixa baixa, sem acento e com um espaco so: "Farmácia  São" -> "farmacia sao". */
function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** A transacao com o texto pesquisavel ja normalizado. */
export interface TransacaoIndexada {
  tx: TransactionDTO;
  texto: string;
}

/**
 * Prepara a lista para a busca. Normalizar custa mais que procurar, entao isso
 * se faz uma vez por lista, e nao a cada letra.
 */
export function indexarTransacoes(transactions: TransactionDTO[]): TransacaoIndexada[] {
  return transactions.map((tx) => ({
    tx,
    // A quebra separa os campos: sem ela o fim da descricao casaria com o
    // comeco da observacao.
    texto: `${normalizar(tx.description)}\n${normalizar(tx.note ?? "")}`,
  }));
}

/** As transacoes cuja descricao ou observacao contem o termo. */
export function buscarTransacoes(indice: TransacaoIndexada[], termo: string): TransactionDTO[] {
  const alvo = normalizar(termo);
  const achadas = alvo ? indice.filter((i) => i.texto.includes(alvo)) : indice;
  return achadas.map((i) => i.tx);
}
