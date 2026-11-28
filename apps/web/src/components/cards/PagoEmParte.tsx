import React from "react";
import type { CreditBillDTO } from "@poup/shared";
import { Money } from "../ui/Money";

/** Quanto ja foi pago e quanto falta, na fatura paga so em parte. */
export function PagoEmParte({ bill }: { bill: CreditBillDTO }) {
  if (bill.paidAt || !bill.paidAmount || bill.remaining <= 0) return null;

  return (
    <p className="text-[11px] text-income">
      <Money value={bill.paidAmount} /> já pagos · faltam <Money value={bill.remaining} />
    </p>
  );
}
