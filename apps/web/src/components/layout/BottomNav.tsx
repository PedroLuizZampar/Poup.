import React, { ComponentType, SVGProps, useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  HomeIcon,
  TransferIcon,
  CreditCardIcon,
  ChartIcon,
  TagIcon,
  TargetIcon,
  MoreIcon,
} from "../icons/Icons";

interface Tab {
  label: string;
  path: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

/**
 * Cinco abas é o teto antes de os rótulos truncarem em 360px. Quatro destinos
 * ficam na barra; o quinto lugar é o "Mais", que guarda o que sobra. Perfil não
 * entra em nenhum dos dois: no mobile ele mora no avatar da topbar.
 */
const TABS: Tab[] = [
  { label: "Início", path: "/", icon: HomeIcon },
  { label: "Transações", path: "/transacoes", icon: TransferIcon },
  { label: "Cartões", path: "/cartoes", icon: CreditCardIcon },
  { label: "Relatórios", path: "/relatorios", icon: ChartIcon },
];

const MAIS: Tab[] = [
  { label: "Categorias", path: "/categorias", icon: TagIcon },
  { label: "Planejamento", path: "/planejamento", icon: TargetIcon },
];

const TAB_CLASSES =
  "relative flex flex-col items-center justify-center gap-0.5 h-full min-w-[56px] focus-ring rounded-tile transition-colors";

/** O rótulo trunca em vez de vazar em telas muito estreitas. */
const LABEL_CLASSES = "text-caption leading-none w-full text-center truncate";

/** Barrinha de aba ativa — a mesma do header no desktop, virada para cima. */
function ActiveIndicator() {
  return (
    <span
      className="absolute top-0 -translate-x-1/2 w-10 h-0.5 bg-primary rounded-full anim-scale-in"
      aria-hidden="true"
    />
  );
}

function tabClasses(isActive: boolean) {
  return `${TAB_CLASSES} ${
    isActive ? "text-primary" : "text-text-secondary active:bg-surface-alt"
  }`;
}

function TabContent({
  icon: Icon,
  label,
  isActive,
}: {
  icon: Tab["icon"];
  label: string;
  isActive: boolean;
}) {
  return (
    <>
      {isActive && <ActiveIndicator />}
      <Icon className="w-6 h-6 shrink-0" aria-hidden="true" />
      <span className={`${LABEL_CLASSES} ${isActive ? "font-bold" : "font-medium"}`}>
        {label}
      </span>
    </>
  );
}

/**
 * Navegação principal do mobile e do tablet.
 *
 * Abaixo de 1024px o `<nav>` do header desaparece, e esta barra o substitui —
 * some a partir de `lg`, onde a navegação do header volta a existir.
 */
export function BottomNav() {
  const [maisAberto, setMaisAberto] = useState(false);
  const location = useLocation();
  const menuRef = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);

  // O "Mais" acende quando a página aberta é uma das que ele guarda: senão a
  // barra ficaria sem aba ativa nenhuma em Categorias e Planejamento.
  const maisAtivo = MAIS.some((item) => location.pathname.startsWith(item.path));

  // Navegar fecha o menu — inclusive pelo voltar do navegador.
  useEffect(() => setMaisAberto(false), [location.pathname]);

  useEffect(() => {
    if (!maisAberto) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMaisAberto(false);
        botaoRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    menuRef.current?.querySelector<HTMLElement>("a")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [maisAberto]);

  return (
    <>
      {maisAberto && (
        // Fundo que fecha ao tocar fora. Fica abaixo da barra (z-30 < z-40)
        // para o toque no próprio "Mais" fechar pelo botão, e não duas vezes.
        <div
          className="lg:hidden fixed inset-0 z-30 bg-black/20 anim-fade-in"
          onClick={() => setMaisAberto(false)}
          aria-hidden="true"
        />
      )}

      <nav
        aria-label="Navegação principal"
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 bg-surface/95 backdrop-blur-md border-t border-border shadow-sh2 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
      >
        {maisAberto && (
          <div
            ref={menuRef}
            id="menu-mais"
            className="absolute right-2 bottom-[calc(100%+0.5rem)] w-56 rounded-card bg-surface p-1.5 shadow-sh3 border border-border anim-fade-up"
          >
            {MAIS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 h-12 rounded-tile text-body transition-colors focus-ring ${
                      isActive
                        ? "font-semibold text-primary bg-primary-soft"
                        : "font-medium text-text-primary active:bg-surface-alt"
                    }`
                  }
                >
                  <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                  {item.label}
                </NavLink>
              );
            })}
          </div>
        )}

        <div className="h-[var(--nav-h)] grid grid-cols-5">
          {TABS.map((tab) => (
            <NavLink
              key={tab.path}
              to={tab.path}
              end={tab.path === "/"}
              className={({ isActive }) => tabClasses(isActive)}
            >
              {({ isActive }) => (
                <TabContent icon={tab.icon} label={tab.label} isActive={isActive} />
              )}
            </NavLink>
          ))}

          <button
            ref={botaoRef}
            type="button"
            onClick={() => setMaisAberto((aberto) => !aberto)}
            aria-expanded={maisAberto}
            aria-controls="menu-mais"
            className={`${tabClasses(maisAtivo || maisAberto)} cursor-pointer`}
          >
            <TabContent icon={MoreIcon} label="Mais" isActive={maisAtivo || maisAberto} />
          </button>
        </div>
      </nav>
    </>
  );
}
