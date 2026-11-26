import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth";
import { withScope } from "../../middleware/withScope";
import { asyncHandler } from "../../middleware/errorHandler";
import { getCardDetail, listCards } from "./cards.service";

export const cardsRouter = Router();

cardsRouter.use(requireAuth);
cardsRouter.use(withScope);

cardsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const cards = await listCards(req.scope!);
    res.json({ cards });
  })
);

cardsRouter.get(
  "/:accountId",
  asyncHandler(async (req, res) => {
    const month = typeof req.query.month === "string" ? req.query.month : undefined;
    const detail = await getCardDetail(req.scope!, req.params.accountId, month);
    res.json(detail);
  })
);
