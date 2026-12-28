/**
 * Datas dos widgets, contadas no fuso de quem usa o app.
 *
 * Um widget mostra "vence em 3 dias" e "dezembro": se a conta fosse em UTC, a
 * partir das 21h de Brasília o dia e, no fim do mês, o mês virariam antes da
 * hora. O fuso é fixo porque o Poup é de uma família no Brasil, e o widget não
 * manda o seu.
 */
export const FUSO = "America/Sao_Paulo";

const UM_DIA_MS = 24 * 60 * 60 * 1000;

/** "AAAA-MM-DD" de hoje no fuso do app. */
export function hojeNoFuso(agora: Date = new Date()): string {
  // en-CA formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

/** "AAAA-MM" de hoje no fuso do app. */
export function mesNoFuso(agora: Date = new Date()): string {
  return hojeNoFuso(agora).slice(0, 7);
}

/** O mês antes de `mes` ("AAAA-MM"). */
export function mesAnterior(mes: string): string {
  const [ano, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(ano, m - 2, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * Dias corridos de hoje até `data` (só o dia conta). Negativo se já passou;
 * `null` sem data. Hoje é 0.
 */
export function diasAte(data: string | null | undefined, agora: Date = new Date()): number | null {
  if (!data) return null;
  const alvo = Date.parse(data.slice(0, 10) + "T00:00:00Z");
  const hoje = Date.parse(hojeNoFuso(agora) + "T00:00:00Z");
  if (Number.isNaN(alvo)) return null;
  return Math.round((alvo - hoje) / UM_DIA_MS);
}

/** Variação percentual de `anterior` para `atual`, ou `null` sem base. */
export function variacao(atual: number, anterior: number): number | null {
  if (!anterior) return null;
  return Math.round(((atual - anterior) / anterior) * 1000) / 10;
}
