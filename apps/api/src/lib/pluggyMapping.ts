import type { Account as PluggyAccount, Transaction as PluggyTransaction } from "pluggy-sdk";
import { proximoDiaUtil } from "./diasUteis";
import { competenciaDoCartao, faturaDoDia } from "./cartao";

/**
 * O calendario do cartao, quando a conta o conhece. Usado so onde o conector
 * nao disse em que fatura a linha cai: o `billForecastDate` da Pluggy, quando
 * vem, continua mandando.
 */
export interface CalendarioDoCartao {
  diaFechamento: number;
  diaVencimento: number;
  /**
   * O mes de vencimento ("YYYY-MM") de cada fatura que a instituicao ja
   * informou, por `pluggyBillId`. Linha vinculada a uma delas cai nela — e
   * fato, e vence o `billForecastDate` do conector, que no Inter discorda.
   */
  mesPorFatura?: Map<string, string>;
}

/**
 * O que a Pluggy manda, traduzido — e nada mais.
 *
 * Estas decisoes viviam dentro do laco do `syncItem`, cercadas de Prisma e de
 * rede, e por isso nunca tiveram teste. Uma delas estava errada havia meses: o
 * estorno de cartao, que chega como CREDIT com valor negativo, era gravado como
 * despesa. Aqui elas sao funcoes puras, e o caso do estorno e um teste de
 * quatro linhas.
 */

/** Quando a Pluggy nao diz quando a fatura vence, o app assume dia 10. */
export const DIA_DE_VENCIMENTO_PADRAO = 10;

/**
 * O valor, sempre positivo — o sinal mora em `type`, e essa e a invariante que
 * o resto do app assume (filtro de faixa de valor, soma de relatorio).
 *
 * Nao-finito vira zero de proposito: um `NaN` viraria `Prisma.Decimal`
 * invalido e derrubaria o `createMany` do lote inteiro, e nao so a linha ruim.
 */
export function valorAbsoluto(raw: number | null | undefined): number {
  if (raw == null || !Number.isFinite(raw)) return 0;
  return Math.abs(raw);
}

/**
 * A direcao do dinheiro.
 *
 * `type` e o dado; o sinal do valor e o palpite. A versao antiga usava os dois
 * ao mesmo tempo (`type === "DEBIT" || raw < 0`), e num cartao de credito isso
 * inverte todo estorno: compra vem DEBIT com valor positivo, devolucao vem
 * CREDIT com valor **negativo**. O `raw < 0` ganhava, e a devolucao virava
 * despesa.
 */
export function sinalDaTransacao(
  type: string | null | undefined,
  raw: number | null | undefined
): "INCOME" | "EXPENSE" {
  const normalizado = String(type ?? "").toUpperCase();
  if (normalizado === "CREDIT") return "INCOME";
  if (normalizado === "DEBIT") return "EXPENSE";
  // Conector que nao mandou `type`: so resta o sinal.
  return (raw ?? 0) < 0 ? "EXPENSE" : "INCOME";
}

/** Sem acento e em caixa baixa, para casar "Aplicação" com "APLICACAO". */
function semAcento(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * A direcao do dinheiro do ponto de vista da conta em que a linha esta.
 *
 * O extrato da poupanca do Inter vem com o ponto de vista da conta corrente:
 * "Aplicação Poupança" chega DEBIT e "Resgate Poupança" chega CREDIT. Na
 * poupanca isso e o contrario do que aconteceu — aplicar e dinheiro entrando,
 * resgatar e dinheiro saindo —, e a tela da poupanca mostrava o deposito como
 * gasto.
 *
 * A correcao olha a descricao, e nao inverte a conta inteira as cegas: assim
 * um conector que ja manda o sinal certo continua certo, e o que nao e
 * aplicacao nem resgate (rendimento, tarifa) segue o `type` da Pluggy.
 */
export function direcaoNaConta(
  tipoDaConta: string | null | undefined,
  descricao: string,
  sinal: "INCOME" | "EXPENSE"
): "INCOME" | "EXPENSE" {
  if (tipoDaConta !== "SAVINGS") return sinal;
  const texto = semAcento(descricao);
  if (/\baplic/.test(texto)) return "INCOME";
  if (/\bresgat/.test(texto)) return "EXPENSE";
  return sinal;
}

/** "YYYY-MM" a partir de um ano e um mes 1-based. */
function chaveDeMes(ano: number, mes: number): string {
  return `${ano}-${String(mes).padStart(2, "0")}`;
}

/**
 * Quantos meses a data da linha ja andou desde a compra.
 *
 * Zero quando nao da para saber — sem `purchaseDate`, ou com uma data anterior
 * a compra. Zero e o valor conservador: mantem o deslocamento por indice
 * inteiro, que e o comportamento que o Mercado Pago exige.
 */
function mesesAndados(purchaseDate: Date | null | undefined, data: Date): number {
  if (!purchaseDate || Number.isNaN(purchaseDate.getTime())) return 0;
  const meses =
    (data.getUTCFullYear() - purchaseDate.getUTCFullYear()) * 12 +
    (data.getUTCMonth() - purchaseDate.getUTCMonth());
  return meses > 0 ? meses : 0;
}

/**
 * O mes da fatura em que a transacao cai, como "YYYY-MM".
 *
 * Duas fontes, nesta ordem: o `billForecastDate` que a Pluggy manda nos
 * conectores Open Finance, e — sem ele — o mes da transacao mais um.
 *
 * Sobre as duas incide o deslocamento da parcela. O motivo e concreto: o
 * Mercado Pago entrega uma compra em 10x como dez transacoes de uma vez, todas
 * com a data da compra e **todas com o mesmo `billForecastDate`**. Tomado ao pe
 * da letra, o campo joga as dez na mesma fatura. O que ele diz, na pratica, e
 * qual e a fatura da *primeira* parcela; da segunda em diante, cada uma anda um
 * mes.
 *
 * Isso vale **enquanto a parcela esta pendente**, e so ai. Quando ela e postada,
 * a Pluggy a vincula a uma fatura e o `billForecastDate` passa a ser o mes
 * *dela* — ja e a resposta certa, e somar o indice em cima empurra a linha para
 * frente. Era o que acontecia: uma parcela 3/8 postada na fatura de agosto era
 * gravada em outubro, e cada fechamento seguinte reempurrava as que faltavam.
 * `jaNaFatura` e o que separa os dois mundos; quem sabe a resposta e o
 * `creditCardMetadata.billId`, que so existe depois do fechamento.
 *
 * Compra a vista tem `installmentNumber` ausente e nao desloca nada.
 *
 * A derivacao erra em um mes para compra feita depois do fechamento da fatura.
 * Modelar fechamento exigiria guardar o dia de fechamento e decidir o que fazer
 * quando ele muda, e so melhoraria os conectores que ja nao mandam
 * `billForecastDate`. Esta anotado no Backlog do spec.
 */
export function mesDaFatura(
  data: Date,
  billForecastDate?: string | null,
  installmentNumber?: number | null,
  jaNaFatura?: boolean,
  /**
   * O mes em que a parcela 1 desta compra caiu, quando alguma parcela ja
   * postada permitiu deduzi-lo (ver `ancorasDeCompra`). Fato vence previsao:
   * com ancora, o forecast do conector nao e consultado.
   */
  ancora?: string | null,
  /**
   * `creditCardMetadata.purchaseDate` — o dia da compra, igual em todas as
   * parcelas dela. E o que revela se `data` ja andou sozinha (ver
   * `mesesAndados`). Ausente, o deslocamento antigo vale inteiro.
   */
  purchaseDate?: Date | null,
  /**
   * Sem `billForecastDate`, o fechamento decide: compra antes dele cai na
   * fatura aberta, compra depois cai na seguinte. Sem calendario, o palpite
   * antigo — o mes seguinte ao da transacao — que erra em um mes para a compra
   * feita depois do fechamento.
   */
  calendario?: CalendarioDoCartao | null
): string {
  let ano: number;
  let mes: number; // 1-based

  if (
    ancora &&
    !jaNaFatura &&
    typeof installmentNumber === "number" &&
    Number.isInteger(installmentNumber) &&
    installmentNumber >= 1
  ) {
    const daAncora = deslocarMes(ancora, installmentNumber - 1);
    if (daAncora) return daAncora;
  }

  if (billForecastDate && /^\d{4}-(0[1-9]|1[0-2])$/.test(billForecastDate)) {
    const [a, m] = billForecastDate.split("-").map(Number);
    ano = a;
    mes = m;
  } else if (calendario) {
    const [a, m] = faturaDoDia(data, calendario.diaFechamento, calendario.diaVencimento)
      .split("-")
      .map(Number);
    ano = a;
    mes = m;
  } else {
    const proximo = new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth() + 1, 1));
    ano = proximo.getUTCFullYear();
    mes = proximo.getUTCMonth() + 1;
  }

  const temIndice =
    !jaNaFatura &&
    typeof installmentNumber === "number" &&
    Number.isInteger(installmentNumber) &&
    installmentNumber >= 1;

  // O deslocamento cobre so a distancia que a **linha** ainda nao andou. O
  // Mercado Pago manda as N parcelas com a data da compra: nenhuma andou, e o
  // indice responde por tudo. O Nubank manda cada parcela datada no mes dela:
  // ela ja chegou no lugar, e somar o indice a empurra de novo — era como a
  // parcela 11/12 de uma compra de junho/2026 ia parar em marco de 2028.
  const deslocamento = temIndice
    ? Math.max(0, installmentNumber! - 1 - mesesAndados(purchaseDate, data))
    : 0;

  // Deixar o `Date` normalizar o excesso de meses e o que faz a virada de ano
  // sair de graca: mes 18 de 2026 vira junho de 2027.
  const deslocado = new Date(Date.UTC(ano, mes - 1 + deslocamento, 1));
  return chaveDeMes(deslocado.getUTCFullYear(), deslocado.getUTCMonth() + 1);
}

export interface DadosDeParcela {
  installmentIndex: number | null;
  installmentTotal: number | null;
  /** "YYYY-MM". Nulo fora de cartao de credito. */
  billMonth: string | null;
  /**
   * A fatura a que a Pluggy ja vinculou a linha. Nulo enquanto a fatura esta
   * aberta — o vinculo nasce no fechamento.
   */
  pluggyBillId: string | null;
}

/** Um inteiro dentro de uma faixa, ou null. */
function inteiroNaFaixa(valor: unknown, min: number, max: number): number | null {
  if (typeof valor !== "number" || !Number.isInteger(valor)) return null;
  return valor >= min && valor <= max ? valor : null;
}

/**
 * Anda `delta` meses numa chave "YYYY-MM". Aceita delta negativo.
 *
 * Deixar o `Date` normalizar o excesso e o que faz a virada de ano sair de
 * graca, nos dois sentidos.
 */
export function deslocarMes(chave: string, delta: number): string | null {
  const casa = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(chave);
  if (!casa) return null;
  const ano = Number(casa[1]);
  const mes = Number(casa[2]);
  const movido = new Date(Date.UTC(ano, mes - 1 + delta, 1));
  return chaveDeMes(movido.getUTCFullYear(), movido.getUTCMonth() + 1);
}

/** Uma parcela, do ponto de vista de quem procura a ancora da compra. */
export interface ParcelaConhecida {
  /** A compra a que ela pertence. Nulo quando nao ha compra a agrupar. */
  purchaseKey: string | null;
  installmentIndex: number | null;
  /** O mes de fatura ja atribuido a esta parcela, "YYYY-MM". */
  billMonth: string | null;
  /**
   * Se a Pluggy ja vinculou a parcela a uma fatura de verdade. So a parcela
   * postada e prova: enquanto e previsao, o mes que vem junto e palpite do
   * conector — e o palpite varia de significado entre conectores.
   */
  postada: boolean;
}

/**
 * Em que mes de fatura a **primeira** parcela de cada compra caiu.
 *
 * Existe porque `billForecastDate` chega com dois significados diferentes, e
 * nao ha como distingui-los olhando uma linha isolada. Nos dados reais:
 *
 * - Uma compra de 8x mandou `forecast` **por parcela** (09, 10, 11, 12, 01).
 * - Outra mandou o **mesmo** `forecast` em todas as oito (09, 09, 09...),
 *   querendo dizer "a primeira cai em setembro".
 *
 * `mesDaFatura` soma `indice - 1` por cima do forecast, o que acerta a segunda
 * e estraga a primeira: as parcelas 4 a 8 foram parar em 2026-12, 2027-02,
 * 2027-04, 2027-06 e 2027-08 — andando de dois em dois meses.
 *
 * A saida do impasse e a parcela **postada**: quando a Pluggy ja vinculou
 * alguma parcela da compra a uma fatura real, aquele mes e fato, e o resto da
 * compra se deduz dele. `ancora = mesDaParcela - (indice - 1)`.
 *
 * Compras sem nenhuma parcela postada nao aparecem no mapa, e continuam no
 * comportamento antigo — que e justamente o que acerta o segundo caso.
 *
 * Entre parcelas postadas que discordem, vence a de menor indice: ela e a mais
 * proxima da ancora e a que menos acumula deslocamento.
 */
export function ancorasDeCompra(parcelas: ParcelaConhecida[]): Map<string, string> {
  const melhorIndice = new Map<string, number>();
  const ancoras = new Map<string, string>();

  for (const parcela of parcelas) {
    if (!parcela.postada) continue;
    if (!parcela.purchaseKey || !parcela.billMonth) continue;
    if (typeof parcela.installmentIndex !== "number" || parcela.installmentIndex < 1) continue;

    const ancora = deslocarMes(parcela.billMonth, -(parcela.installmentIndex - 1));
    if (!ancora) continue;

    const atual = melhorIndice.get(parcela.purchaseKey);
    if (atual !== undefined && atual <= parcela.installmentIndex) continue;

    melhorIndice.set(parcela.purchaseKey, parcela.installmentIndex);
    ancoras.set(parcela.purchaseKey, ancora);
  }

  return ancoras;
}

/**
 * Os tres campos de cartao de uma transacao.
 *
 * `creditCardMetadata` presente e o unico sinal confiavel de que a linha e de
 * cartao — dai `billMonth` sair preenchido mesmo para compra a vista, que tem
 * fatura sem ter parcela.
 *
 * Numero e total andam juntos: "3 de ?" e "? de 10" nao sao exibiveis, entao um
 * sem o outro derruba os dois.
 */
export function dadosDeParcela(
  pTx: Pick<PluggyTransaction, "date" | "creditCardMetadata">,
  /** O mes da parcela 1 desta compra, quando conhecido. Ver `ancorasDeCompra`. */
  ancora?: string | null,
  /**
   * Presente so em conta de cartao. E o que da fatura a uma linha de cartao que
   * chegou sem `creditCardMetadata` — sem ele, a compra pesava no dia em que
   * foi feita, e nao na fatura em que vai ser cobrada.
   */
  calendario?: CalendarioDoCartao | null
): DadosDeParcela {
  const meta = pTx.creditCardMetadata;
  if (!meta) {
    return {
      installmentIndex: null,
      installmentTotal: null,
      billMonth: calendario
        ? faturaDoDia(new Date(pTx.date), calendario.diaFechamento, calendario.diaVencimento)
        : null,
      pluggyBillId: null,
    };
  }

  const total = inteiroNaFaixa(meta.totalInstallments, 1, 999);
  const indice = total === null ? null : inteiroNaFaixa(meta.installmentNumber, 1, total);

  // O deslocamento usa o indice **ja validado**: uma parcela "0 de 10" nao pode
  // empurrar a fatura para tras.
  const pluggyBillId = meta.billId ?? null;
  // Vinculada a uma fatura = postada, e ai o forecast ja e o mes desta parcela.
  const billMonth = mesDaFatura(
    new Date(pTx.date),
    meta.billForecastDate,
    indice,
    pluggyBillId !== null,
    ancora,
    meta.purchaseDate ? new Date(meta.purchaseDate) : null,
    calendario
  );

  return indice === null
    ? { installmentIndex: null, installmentTotal: null, billMonth, pluggyBillId }
    : { installmentIndex: indice, installmentTotal: total, billMonth, pluggyBillId };
}

/**
 * A data de vencimento, do cruzamento do mes da fatura com o dia da conta.
 *
 * Nao e coluna de propósito: derivar na leitura faz com que corrigir o dia de
 * vencimento do cartao conserte todas as parcelas de uma vez, sem backfill.
 *
 * O limite ao ultimo dia do mes existe para vencimento 31 em fevereiro. Sem
 * ele, `Date.UTC(2026, 1, 31)` vira 3 de marco em silencio.
 *
 * O resultado passa pelo calendario de dias uteis: vencimento em fim de semana
 * ou feriado anda para o proximo dia util, que e o que o emissor faz.
 */
export function vencimentoDaFatura(billMonth: string | null, dueDay: number | null): Date | null {
  if (!billMonth || dueDay == null) return null;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(billMonth)) return null;
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) return null;

  const [ano, mes] = billMonth.split("-").map(Number);
  // Dia 0 do mes seguinte e o ultimo dia deste.
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const nominal = new Date(Date.UTC(ano, mes - 1, Math.min(dueDay, ultimoDia)));
  // O emissor nao cobra em sabado, domingo ou feriado: posterga. Mostrar a data
  // nominal faria o app discordar do banco em alguns dias por ano.
  return proximoDiaUtil(nominal);
}

/**
 * O dia de vencimento com que uma conta de credito nasce.
 *
 * A Pluggy manda a data de vencimento da fatura corrente; o dia dela e o que
 * vale para as proximas. Sem esse dado, 10 — um numero comum, e sobretudo um
 * numero, porque a tela exige que o campo nunca fique vazio.
 */
export function diaDeVencimentoInicial(pAccount: Pick<PluggyAccount, "creditData">): number {
  const bruta = pAccount?.creditData?.balanceDueDate;
  if (!bruta) return DIA_DE_VENCIMENTO_PADRAO;

  const data = bruta instanceof Date ? bruta : new Date(bruta);
  if (Number.isNaN(data.getTime())) return DIA_DE_VENCIMENTO_PADRAO;

  const dia = data.getUTCDate();
  return dia >= 1 && dia <= 31 ? dia : DIA_DE_VENCIMENTO_PADRAO;
}

/**
 * O mes em que a transacao conta.
 *
 * Transacao de cartao (a que tem `billMonth`) conta no mes da compra, e cada
 * parcela no mes seguinte ao da anterior — ver `competenciaDoCartao`. Ela nao
 * conta no mes da fatura: a fatura ja tem tela propria, e contar ali repetia no
 * painel de um mes que nem comecou o que "Proximas faturas" ja mostra. Todo o
 * resto conta no proprio dia.
 */
export function competenciaDaTransacao(linha: {
  date: Date;
  billMonth: string | null;
  purchaseDate?: Date | null;
  installmentIndex?: number | null;
  installmentTotal?: number | null;
}): Date {
  if (!linha.billMonth) return linha.date;
  return competenciaDoCartao(linha);
}
