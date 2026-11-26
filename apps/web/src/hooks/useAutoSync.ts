import { useEffect, useRef } from "react";
import type { UserDTO } from "@poup/shared";
import { checkNotifications, fetchItems, syncItem } from "../lib/api";
import {
  checagemDeHojeFeita,
  precisaSincronizar,
  registrarChecagem,
  registrarTentativa,
  ultimaTentativa,
} from "../lib/autoSync";
import { notifySuggestionsChanged } from "./useSuggestionsCount";
import { notifyDataChanged } from "./useDataChanged";

/**
 * Sincroniza ao abrir o app, quando ha motivo (ver `precisaSincronizar`), e
 * gera os alertas do dia.
 *
 * Silencioso de proposito: e trabalho de fundo, e uma falha aqui (sem
 * credencial, sem conexao, Pluggy fora) ja tem lugar proprio para aparecer — o
 * botao de sincronizar. Um toast de erro a cada abertura seria ruido.
 *
 * Roda de novo quando a aba volta a ficar visivel: e o caso do PWA que fica
 * aberto no celular por dias.
 */
export function useAutoSync(user: UserDTO, onAlerts?: () => void): void {
  const rodando = useRef(false);

  useEffect(() => {
    async function talvezSincronizar() {
      if (rodando.current || document.visibilityState !== "visible") return;
      rodando.current = true;
      try {
        const agora = Date.now();
        const items = await fetchItems().catch(() => []);
        let mudou = false;

        if (precisaSincronizar(items, user.id, agora, ultimaTentativa(user.id))) {
          registrarTentativa(user.id, agora);
          const res = await syncItem().catch(() => null);
          mudou = res !== null;
        }

        const hoje = new Date().toISOString().slice(0, 10);
        if (mudou || !checagemDeHojeFeita(user.id, hoje)) {
          await checkNotifications().catch(() => undefined);
          registrarChecagem(user.id, hoje);
          onAlerts?.();
        }

        if (mudou) {
          notifySuggestionsChanged();
          notifyDataChanged();
        }
      } finally {
        rodando.current = false;
      }
    }

    void talvezSincronizar();
    document.addEventListener("visibilitychange", talvezSincronizar);
    return () => document.removeEventListener("visibilitychange", talvezSincronizar);
  }, [user.id]);
}
