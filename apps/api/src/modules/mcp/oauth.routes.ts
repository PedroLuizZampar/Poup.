import express, { Request, Response, Router } from "express";
import cors from "cors";
import { requireAuth } from "../../middleware/requireAuth";
import { asyncHandler } from "../../middleware/errorHandler";
import { rateLimit } from "../../middleware/rateLimit";
import {
  decidirPedido,
  ESCOPO,
  infoDoPedido,
  OAuthError,
  registrarCliente,
  renovarToken,
  trocarCodigo,
  validarPedido,
  type PedidoDeAutorizacao,
} from "./oauth.service";

/**
 * O endereco publico desta instalacao, como o cliente o ve.
 *
 * `PUBLIC_APP_URL` vence quando definido. Sem ele, sai da propria requisicao:
 * na Vercel o `trust proxy` faz `req.protocol` ler o `x-forwarded-proto`, entao
 * o resultado e o `https://dominio` que o cliente usou.
 */
export function origemPublica(req: Request): string {
  const fixa = process.env.PUBLIC_APP_URL?.trim();
  if (fixa) return fixa.replace(/\/$/, "");
  return `${req.protocol}://${req.get("host")}`;
}

export function urlDosMetadadosDoRecurso(req: Request): string {
  return `${origemPublica(req)}/.well-known/oauth-protected-resource/api/mcp`;
}

/**
 * Tudo aqui e chamado por clientes MCP, de qualquer origem — inclusive por
 * aplicacoes no navegador. Nenhuma destas rotas depende de cookie, entao CORS
 * aberto nao expoe nada: quem nao tem o token nao tem o que mandar.
 */
export const corsAberto = cors({
  origin: "*",
  maxAge: 86400,
  // O cliente no navegador precisa ler o 401 para descobrir o OAuth.
  exposedHeaders: ["WWW-Authenticate", "Mcp-Session-Id"],
});

// ---------------------------------------------------------------------------
// Metadados (montados na raiz do app, fora de /api)
// ---------------------------------------------------------------------------

export const wellKnownRouter = Router();
wellKnownRouter.use(corsAberto);

function metadadosDoRecurso(req: Request, res: Response) {
  const origem = origemPublica(req);
  res.json({
    resource: `${origem}/api/mcp`,
    authorization_servers: [origem],
    scopes_supported: [ESCOPO],
    bearer_methods_supported: ["header"],
    resource_name: "Poup",
  });
}

function metadadosDoServidor(req: Request, res: Response) {
  const origem = origemPublica(req);
  res.json({
    issuer: origem,
    authorization_endpoint: `${origem}/api/oauth/authorize`,
    token_endpoint: `${origem}/api/oauth/token`,
    registration_endpoint: `${origem}/api/oauth/register`,
    scopes_supported: [ESCOPO],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${origem}/perfil`,
  });
}

// RFC 9728: o caminho do recurso vai depois do sufixo. A versao sem ele fica
// para clientes que so olham a raiz.
wellKnownRouter.get("/oauth-protected-resource", metadadosDoRecurso);
wellKnownRouter.get("/oauth-protected-resource/api/mcp", metadadosDoRecurso);
wellKnownRouter.get("/oauth-authorization-server", metadadosDoServidor);
wellKnownRouter.get("/oauth-authorization-server/api/mcp", metadadosDoServidor);

// ---------------------------------------------------------------------------
// Endpoints OAuth (/api/oauth)
// ---------------------------------------------------------------------------

export const oauthRouter = Router();
oauthRouter.use(corsAberto);
oauthRouter.use(express.json({ limit: "32kb" }));
oauthRouter.use(express.urlencoded({ extended: false, limit: "32kb" }));

function responderErro(res: Response, err: unknown) {
  if (err instanceof OAuthError) {
    return res.status(err.status).json({ error: err.code, error_description: err.description });
  }
  throw err;
}

function semCache(res: Response) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
}

const limiteDeRegistro = rateLimit({
  scope: "oauth-register",
  windowMs: 60 * 60 * 1000,
  max: 30,
  message: "Muitos registros de cliente. Tente mais tarde.",
});

const limiteDeToken = rateLimit({
  scope: "oauth-token",
  windowMs: 15 * 60 * 1000,
  max: 120,
  message: "Muitas requisições de token. Tente mais tarde.",
});

oauthRouter.post(
  "/register",
  limiteDeRegistro,
  asyncHandler(async (req, res) => {
    try {
      semCache(res);
      res.status(201).json(await registrarCliente(req.body));
    } catch (err) {
      responderErro(res, err);
    }
  })
);

function lerPedido(fonte: Record<string, unknown>): PedidoDeAutorizacao {
  const texto = (k: string) => (typeof fonte[k] === "string" ? (fonte[k] as string) : undefined);
  return {
    response_type: texto("response_type"),
    client_id: texto("client_id"),
    redirect_uri: texto("redirect_uri"),
    code_challenge: texto("code_challenge"),
    code_challenge_method: texto("code_challenge_method"),
    state: texto("state"),
    scope: texto("scope"),
    resource: texto("resource"),
  };
}

function paginaDeErro(mensagem: string): string {
  const seguro = mensagem.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Poup — autorização</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#1f2a27"><h1 style="font-size:1.25rem">Não foi possível autorizar</h1><p>${seguro}</p><p>Volte ao aplicativo que pediu o acesso e tente conectar de novo.</p></body></html>`;
}

/**
 * Onde o cliente manda a pessoa. Valida o pedido e, se estiver certo, entrega
 * para a tela de consentimento do app (`/oauth/autorizar`), que e quem sabe
 * fazer login e perguntar. Os parametros vao junto na query.
 */
oauthRouter.get(
  "/authorize",
  asyncHandler(async (req, res) => {
    const pedido = lerPedido(req.query as Record<string, unknown>);
    const v = await validarPedido(pedido);
    if (v.tipo === "pagina") {
      return res.status(400).type("html").send(paginaDeErro(v.mensagem));
    }
    if (v.tipo === "redirecionar") return res.redirect(302, v.url);

    const query = new URLSearchParams(
      Object.entries({ ...pedido, redirect_uri: v.redirectUri }).filter(
        (e): e is [string, string] => typeof e[1] === "string"
      )
    );
    res.redirect(302, `/oauth/autorizar?${query.toString()}`);
  })
);

/** O que a tela de consentimento mostra. Exige a sessao do app. */
oauthRouter.get(
  "/authorize/info",
  requireAuth,
  asyncHandler(async (req, res) => {
    try {
      res.json(await infoDoPedido(lerPedido(req.query as Record<string, unknown>)));
    } catch (err) {
      responderErro(res, err);
    }
  })
);

/** A decisao da pessoa. Exige a sessao do app: e ela quem autoriza. */
oauthRouter.post(
  "/authorize/decision",
  requireAuth,
  asyncHandler(async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const redirectTo = await decidirPedido(
        req.userId!,
        lerPedido(body),
        body.approved === true,
        origemPublica(req)
      );
      res.json({ redirectTo });
    } catch (err) {
      responderErro(res, err);
    }
  })
);

oauthRouter.post(
  "/token",
  limiteDeToken,
  asyncHandler(async (req, res) => {
    semCache(res);
    const body = (req.body ?? {}) as Record<string, string | undefined>;

    // Cliente publico manda o client_id no corpo; aceita tambem no Basic, que
    // alguns clientes usam por padrao mesmo sem segredo.
    let clientId = body.client_id;
    const basic = req.headers.authorization;
    if (!clientId && basic?.startsWith("Basic ")) {
      clientId = decodeURIComponent(
        Buffer.from(basic.slice(6), "base64").toString("utf8").split(":")[0] ?? ""
      );
    }

    try {
      if (body.grant_type === "authorization_code") {
        return res.json(
          await trocarCodigo({
            code: body.code,
            redirect_uri: body.redirect_uri,
            client_id: clientId,
            code_verifier: body.code_verifier,
          })
        );
      }
      if (body.grant_type === "refresh_token") {
        return res.json(await renovarToken({ refresh_token: body.refresh_token, client_id: clientId }));
      }
      throw new OAuthError("unsupported_grant_type", "Use authorization_code ou refresh_token.");
    } catch (err) {
      responderErro(res, err);
    }
  })
);
