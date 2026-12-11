import React, { useEffect, useState } from "react";
import type { OAuthAuthorizationInfoDTO, UserDTO } from "@poup/shared";
import { decideOAuthAuthorization, fetchOAuthAuthorizationInfo, clearToken } from "../lib/api";
import { Logo } from "../components/icons/Logo";
import { Button } from "../components/ui/Button";
import { CheckIcon, ShieldIcon } from "../components/icons/Icons";

/** O caminho da tela de consentimento. O `/api/oauth/authorize` manda para cá. */
export const CAMINHO_DO_CONSENTIMENTO = "/oauth/autorizar";

const O_QUE_PODE = [
  "Ver contas, saldos, cartões e faturas",
  "Ver transações, categorias, orçamentos e metas",
  "Ver relatórios e a projeção do mês",
];

/**
 * "Permitir que o Claude leia suas finanças?" — a tela do meio do OAuth.
 *
 * Chega aqui quem o cliente MCP mandou autorizar, com o pedido na query. O
 * login, se faltar, já aconteceu antes: o `App` mostra a tela de entrada e
 * volta para cá com a sessão. A decisão vai para a API, que devolve para onde
 * o navegador segue — o cliente, com o código ou com a recusa.
 *
 * O nome do cliente vem do próprio cliente e não prova nada; o domínio para
 * onde o código vai, sim. Por isso ele aparece em destaque.
 */
export function OAuthConsentPage({ user, onSwitchAccount }: { user: UserDTO; onSwitchAccount: () => void }) {
  const query = window.location.search;
  const [info, setInfo] = useState<OAuthAuthorizationInfoDTO | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [decidindo, setDecidindo] = useState<"sim" | "nao" | null>(null);

  useEffect(() => {
    fetchOAuthAuthorizationInfo(query)
      .then(setInfo)
      .catch((err: Error) => setErro(err.message || "Pedido de autorização inválido."));
  }, [query]);

  async function decidir(approved: boolean) {
    try {
      setDecidindo(approved ? "sim" : "nao");
      const { redirectTo } = await decideOAuthAuthorization(query, approved);
      window.location.assign(redirectTo);
    } catch (err: any) {
      setErro(err.message || "Não foi possível concluir a autorização.");
      setDecidindo(null);
    }
  }

  return (
    <div className="min-h-dvh flex items-center justify-center bg-bg p-4 anim-fade-in">
      <div className="w-full max-w-md bg-surface rounded-panel shadow-sh3 border border-border p-6 sm:p-8 flex flex-col gap-6">
        <div className="flex flex-col items-center text-center gap-2">
          <div className="w-12 h-12 rounded-tile bg-primary-soft flex items-center justify-center mb-1 shadow-sh1">
            <Logo className="w-7 h-7 text-primary" />
          </div>

          {erro ? (
            <>
              <h1 className="font-display font-bold text-xl text-text-primary">
                Não foi possível autorizar
              </h1>
              <p className="text-sm text-text-secondary leading-relaxed">{erro}</p>
              <p className="text-xs text-text-secondary">
                Volte ao aplicativo que pediu o acesso e tente conectar de novo.
              </p>
            </>
          ) : !info ? (
            <div className="w-8 h-8 my-6 border-4 border-primary-soft border-t-primary rounded-full animate-spin" />
          ) : (
            <>
              <h1 className="font-display font-bold text-xl text-text-primary leading-snug">
                Permitir que <span className="text-primary">{info.clientName}</span> leia suas
                finanças?
              </h1>
              <p className="text-xs text-text-secondary">
                O acesso será enviado para{" "}
                <span className="font-semibold text-text-primary">{info.redirectHost}</span>
              </p>
            </>
          )}
        </div>

        {info && !erro && (
          <>
            <div className="flex flex-col gap-2 p-4 rounded-card bg-surface-alt/50 border border-border">
              {O_QUE_PODE.map((item) => (
                <div key={item} className="flex items-start gap-2 text-sm text-text-primary">
                  <CheckIcon className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{item}</span>
                </div>
              ))}
              <div className="flex items-start gap-2 text-sm text-text-secondary mt-1">
                <ShieldIcon className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>Só leitura: nada pode ser alterado, criado ou apagado.</span>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Button
                variant="primary"
                size="lg"
                fullWidth
                loading={decidindo === "sim"}
                disabled={decidindo !== null}
                onClick={() => void decidir(true)}
              >
                Permitir acesso
              </Button>
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                loading={decidindo === "nao"}
                disabled={decidindo !== null}
                onClick={() => void decidir(false)}
              >
                Negar
              </Button>
            </div>

            <div className="flex flex-col items-center gap-1 text-[11px] text-text-secondary text-center leading-relaxed">
              <p>
                Entrando como <span className="font-semibold text-text-primary">{user.name}</span>{" "}
                ({user.email}) ·{" "}
                <button
                  type="button"
                  className="underline hover:text-text-primary focus-ring rounded"
                  onClick={() => {
                    clearToken();
                    onSwitchAccount();
                  }}
                >
                  Usar outra conta
                </button>
              </p>
              <p>Você pode revogar este acesso a qualquer momento em Perfil → Conectar ao Claude.</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
