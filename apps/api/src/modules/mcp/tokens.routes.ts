import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth";
import { asyncHandler } from "../../middleware/errorHandler";
import { criarToken, listarTokens, revogarToken } from "./tokens.service";

/**
 * Gestao dos tokens do MCP, pelo app. Autenticada pela sessao de sempre (JWT):
 * e a pessoa logada quem cria e revoga os proprios tokens. O token em si nunca
 * autentica aqui — com ele nao se cria outro token.
 */
export const mcpTokensRouter = Router();

mcpTokensRouter.use(requireAuth);

const criarSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Dê um nome ao token")
    .max(60, "Nome muito longo"),
});

mcpTokensRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    res.json({ tokens: await listarTokens(req.userId!) });
  })
);

mcpTokensRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { name } = criarSchema.parse(req.body);
    res.status(201).json(await criarToken(req.userId!, name));
  })
);

mcpTokensRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await revogarToken(req.userId!, req.params.id);
    res.json({ success: true });
  })
);
