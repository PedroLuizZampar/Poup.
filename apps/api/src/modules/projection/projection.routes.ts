import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth";
import { withScope } from "../../middleware/withScope";
import { asyncHandler } from "../../middleware/errorHandler";
import { getProjection } from "./projection.service";

export const projectionRouter = Router();

projectionRouter.use(requireAuth);
projectionRouter.use(withScope);

/** Sem `month`, o proximo mes. `owner` filtra um membro, como no relatorio. */
projectionRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const month = typeof req.query.month === "string" ? req.query.month : undefined;
    const owner = typeof req.query.owner === "string" ? req.query.owner : undefined;
    res.json(await getProjection(req.scope!, month, new Date(), owner));
  })
);
