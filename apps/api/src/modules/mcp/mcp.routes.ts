import express, { NextFunction, Request, Response, Router } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { resolveScope } from "../../lib/scope";
import { asyncHandler } from "../../middleware/errorHandler";
import { autenticarToken } from "./tokens.service";
import { criarServidorMcp } from "./mcp.server";
import { corsAberto, urlDosMetadadosDoRecurso } from "./oauth.routes";

/**
 * O servidor MCP, em `/api/mcp`, pelo transporte "Streamable HTTP".
 *
 * Sem sessao (`sessionIdGenerator: undefined`) e com resposta JSON em vez de
 * SSE: numa funcao serverless nao ha processo que guarde sessao entre uma
 * requisicao e outra, nem que segure um stream aberto. Cada POST traz a
 * mensagem inteira, monta o servidor do dono do token, responde e acaba. Todas
 * as ferramentas sao leituras curtas, entao nada se perde com isso.
 *
 * A autenticacao e um token `poup_...`: o pessoal, gerado no Perfil, ou o que
 * o OAuth emite quando a pessoa autoriza um cliente que so recebeu o link. O
 * JWT da sessao do app nao vale aqui.
 *
 * Montado fora do router da API, com CORS aberto: quem chama e cliente MCP, de
 * qualquer origem, e a autenticacao nao depende de cookie.
 */
export const mcpRouter = Router();
mcpRouter.use(corsAberto);
mcpRouter.use(express.json({ limit: "1mb" }));

function erroJsonRpc(res: Response, status: number, message: string) {
  res.status(status).json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null });
}

async function requireApiToken(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : null;

  const userId = token ? await autenticarToken(token) : null;
  if (!userId) {
    // E este cabecalho que faz um cliente que so tem o link descobrir o OAuth:
    // ele segue os metadados, registra-se e manda a pessoa autorizar.
    res.setHeader(
      "WWW-Authenticate",
      `Bearer resource_metadata="${urlDosMetadadosDoRecurso(req)}"` +
        (token ? ', error="invalid_token"' : "")
    );
    return erroJsonRpc(
      res,
      401,
      "Token do Poup ausente, inválido ou vencido. Conecte pelo OAuth ou gere um token em Perfil → Conectar ao Claude."
    );
  }

  req.userId = userId;
  next();
}

mcpRouter.post(
  "/",
  asyncHandler(requireApiToken),
  asyncHandler(async (req, res) => {
    const scope = await resolveScope(req.userId!);
    const server = await criarServidorMcp(scope);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on("close", () => {
      void transport.close();
      void server.close();
    });

    await server.connect(transport);
    // O corpo ja chegou parseado pelo `express.json` deste router.
    await transport.handleRequest(req, res, req.body);
  })
);

// Sem sessao, nao ha stream de notificacoes (GET) nem sessao a encerrar (DELETE).
mcpRouter.get("/", (_req, res) => erroJsonRpc(res, 405, "Método não permitido."));
mcpRouter.delete("/", (_req, res) => erroJsonRpc(res, 405, "Método não permitido."));
