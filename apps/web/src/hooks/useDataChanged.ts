import { useEffect, useRef } from "react";

/**
 * "Os dados do servidor mudaram por baixo da tela."
 *
 * O sync automatico roda no layout, longe das telas que mostram o resultado.
 * Mesmo padrao de `notifySuggestionsChanged`: quem muda grita, quem mostra
 * escuta — sem passar callback por props que nao tem nada a ver com isso.
 */
const ouvintes = new Set<() => void>();

export function notifyDataChanged(): void {
  for (const ouvinte of ouvintes) ouvinte();
}

export function useDataChanged(callback: () => void): void {
  const atual = useRef(callback);
  atual.current = callback;

  useEffect(() => {
    const ouvinte = () => atual.current();
    ouvintes.add(ouvinte);
    return () => {
      ouvintes.delete(ouvinte);
    };
  }, []);
}
