import { Router } from "express";
import { z } from "zod";
import { listAccounts, updateAccount } from "./accounts.service";
import { requireAuth } from "../../middleware/requireAuth";
import { withScope } from "../../middleware/withScope";
import { asyncHandler } from "../../middleware/errorHandler";

export const accountsRouter = Router();

accountsRouter.use(requireAuth);
accountsRouter.use(withScope);

const accountTypeSchema = z.enum([
  "CHECKING",
  "SAVINGS",
  "CREDIT",
  "DEBIT_CARD",
  "INVESTMENT",
]);

const updateAccountSchema = z.object({
  name: z.string().max(80, "Nome muito longo").nullable().optional(),
  excludedFromBalance: z.boolean().optional(),
  customType: accountTypeSchema.nullable().optional(),
  customCreditLimit: z
    .number()
    .positive("O limite tem de ser maior que zero")
    .max(10_000_000, "Limite alto demais")
    .nullable()
    .optional(),
});

accountsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const accounts = await listAccounts(req.scope!);
    res.json({ accounts });
  })
);

accountsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const input = updateAccountSchema.parse(req.body);
    const account = await updateAccount(req.scope!, req.params.id, input);
    res.json({ account });
  })
);
