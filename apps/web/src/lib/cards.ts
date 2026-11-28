import type { CreditBillDTO, CreditBillStatus, CreditCardDTO, CreditCardLimitDTO } from "@poup/shared";
import type { ProgressStatus } from "../components/ui/ProgressBar";
import type { BadgeVariant } from "../components/ui/Badge";

/** "dd/mm", em UTC — as datas da fatura sao dias de calendario. */
export function diaEMes(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** A cor da barra de limite: a mesma regua do aviso no sininho. */
export function statusDoLimite(limite: Pick<CreditCardLimitDTO, "percentage">): ProgressStatus {
  if (limite.percentage >= 100) return "exceeded";
  if (limite.percentage >= 80) return "warning";
  return "ok";
}

export const ROTULO_DA_FATURA: Record<CreditBillStatus, string> = {
  OPEN: "Aberta",
  CLOSED: "Fechada",
  PAID: "Paga",
  FUTURE: "Futura",
  // Nao "vencida": no banco isso quer dizer atrasada, e o app nao sabe se foi
  // paga quando o conector nao informa.
  PAST: "Anterior",
};

export const COR_DA_FATURA: Record<CreditBillStatus, BadgeVariant> = {
  OPEN: "info",
  CLOSED: "warning",
  PAID: "success",
  FUTURE: "neutral",
  PAST: "neutral",
};

/**
 * Dias ate uma data, contados por dia de calendario. Negativo quando ja passou.
 * `agora` e injetavel para o teste.
 */
export function diasAte(iso: string, agora: Date = new Date()): number {
  const alvo = new Date(iso);
  const hoje = Date.UTC(agora.getFullYear(), agora.getMonth(), agora.getDate());
  const dia = Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth(), alvo.getUTCDate());
  return Math.round((dia - hoje) / (24 * 60 * 60 * 1000));
}

/** "hoje", "amanhã", "em 5 dias", "há 2 dias". */
export function prazo(iso: string, agora: Date = new Date()): string {
  const dias = diasAte(iso, agora);
  if (dias === 0) return "hoje";
  if (dias === 1) return "amanhã";
  if (dias > 1) return `em ${dias} dias`;
  if (dias === -1) return "ontem";
  return `há ${-dias} dias`;
}

/** A frase de calendario de uma fatura, como o app do banco escreve. */
export function calendarioDaFatura(bill: CreditBillDTO, agora: Date = new Date()): string {
  switch (bill.status) {
    case "OPEN":
      return `Fecha ${prazo(bill.closingDate, agora)} (${diaEMes(bill.closingDate)}) · vence ${diaEMes(bill.dueDate)}`;
    case "CLOSED":
      return `Fechou ${diaEMes(bill.closingDate)} · vence ${prazo(bill.dueDate, agora)} (${diaEMes(bill.dueDate)})`;
    case "PAID":
      if (!bill.paidAt) return `Venceu ${diaEMes(bill.dueDate)}`;
      // Paga antes de fechar: ainda recebe compras, e a data em que fecha importa.
      return diasAte(bill.closingDate, agora) > 0
        ? `Paga em ${diaEMes(bill.paidAt)} · fecha ${diaEMes(bill.closingDate)}`
        : `Paga em ${diaEMes(bill.paidAt)}`;
    case "FUTURE":
      return `Fecha ${diaEMes(bill.closingDate)} · vence ${diaEMes(bill.dueDate)}`;
    case "PAST":
      return `Venceu ${diaEMes(bill.dueDate)}`;
  }
}

export interface ProximaFatura {
  /** O mes do vencimento, "YYYY-MM". */
  month: string;
  amount: number;
  /** O status comum a todos os cartoes; nulo quando eles discordam. */
  status: CreditBillStatus | null;
  /** O cartao, quando so um tem fatura neste mes — para o link ir direto. */
  accountId: string | null;
  /** Se e a fatura aberta do cartao do link (abre sem `?fatura=`). */
  isOpen: boolean;
}

/**
 * O que ainda falta pagar, somado por mes entre os cartoes: a fatura fechada, a
 * aberta e as futuras com parcela agendada. A ja paga fica de fora.
 */
export function proximasFaturas(cards: CreditCardDTO[]): ProximaFatura[] {
  const porMes = new Map<string, { bills: { card: CreditCardDTO; bill: CreditBillDTO }[] }>();
  for (const card of cards) {
    const bills = [...(card.closedBill ? [card.closedBill] : []), card.openBill, ...card.upcoming];
    for (const bill of bills) {
      if (bill.remaining <= 0) continue;
      const grupo = porMes.get(bill.month) ?? { bills: [] };
      grupo.bills.push({ card, bill });
      porMes.set(bill.month, grupo);
    }
  }

  return [...porMes.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, { bills }]) => {
      const status = bills.every((b) => b.bill.status === bills[0].bill.status) ? bills[0].bill.status : null;
      const unico = bills.length === 1 ? bills[0] : null;
      return {
        month,
        amount: Math.round(bills.reduce((s, b) => s + b.bill.remaining, 0) * 100) / 100,
        status,
        accountId: unico?.card.accountId ?? null,
        isOpen: unico ? unico.card.openBill.month === month : false,
      };
    });
}
