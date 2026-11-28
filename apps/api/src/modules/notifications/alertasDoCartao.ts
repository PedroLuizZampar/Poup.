import type { CreditCardDTO } from "@poup/shared";
import { inicioDoDia } from "../../lib/cartao";

export interface AlertaDoCartao {
  /** Estavel entre leituras: e a chave da deduplicacao. */
  title: string;
  body: string;
  severity: "INFO" | "WARNING" | "ERROR";
  link: string;
}

/** A partir de quantos dias antes do vencimento o aviso sai. */
export const DIAS_DE_ANTECEDENCIA = 3;
/** O uso do limite que vira aviso. */
export const LIMITE_DE_ATENCAO = 80;

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

const DIA_MS = 24 * 60 * 60 * 1000;

function reais(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function diaEMes(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function nomeDoMes(chave: string): string {
  return MESES[Number(chave.slice(5, 7)) - 1];
}

/**
 * Os avisos que um cartao merece hoje.
 *
 * O titulo nao carrega numero que muda de um dia para o outro ("vence em 2
 * dias"): e por ele que a deduplicacao reconhece o aviso ja dado, e um titulo
 * que muda todo dia viraria um aviso por dia.
 */
export function alertasDoCartao(card: CreditCardDTO, agora: Date): AlertaDoCartao[] {
  const alertas: AlertaDoCartao[] = [];
  const link = `/cartoes/${card.accountId}`;
  const hoje = inicioDoDia(agora).getTime();

  const fechada = card.closedBill;
  if (fechada && fechada.remaining > 0) {
    const faltam = Math.round((new Date(fechada.dueDate).getTime() - hoje) / DIA_MS);
    const mes = nomeDoMes(fechada.month);

    if (faltam <= DIAS_DE_ANTECEDENCIA) {
      const quando = faltam <= 0 ? "hoje" : faltam === 1 ? "amanhã" : `em ${faltam} dias`;
      alertas.push({
        title: `Fatura de ${mes} do ${card.name} vence dia ${diaEMes(fechada.dueDate)}`,
        body: `A fatura de ${reais(fechada.remaining)} vence ${quando}.${
          card.minimumPayment ? ` Pagamento mínimo: ${reais(card.minimumPayment)}.` : ""
        }`,
        severity: faltam <= 1 ? "ERROR" : "WARNING",
        link,
      });
    } else {
      alertas.push({
        title: `Fatura de ${mes} do ${card.name} fechou`,
        body: `Fechou em ${reais(fechada.amount)} e vence dia ${diaEMes(fechada.dueDate)}.`,
        severity: "INFO",
        link,
      });
    }
  }

  const limite = card.limit;
  if (limite && limite.percentage >= LIMITE_DE_ATENCAO) {
    const esgotado = limite.percentage >= 100;
    alertas.push({
      title: esgotado
        ? `Limite do ${card.name} esgotado`
        : `Limite do ${card.name} acima de ${LIMITE_DE_ATENCAO}%`,
      body: esgotado
        ? `O cartão usou ${reais(limite.used)} de ${reais(limite.total)}. Novas compras podem ser recusadas.`
        : `O cartão usou ${limite.percentage}% do limite: sobram ${reais(limite.available)} de ${reais(limite.total)}.`,
      severity: esgotado ? "ERROR" : "WARNING",
      link,
    });
  }

  return alertas;
}
