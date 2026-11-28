import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { AccountDTO, CreditCardDetailDTO, TransactionDTO } from "@poup/shared";
import { fetchAccounts, fetchCardDetail } from "../lib/api";
import { Card } from "../components/ui/Card";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Money } from "../components/ui/Money";
import { InstitutionLogo } from "../components/ui/InstitutionLogo";
import { CategoryTile } from "../components/ui/CategoryTile";
import { CardSkeleton, TableRowSkeleton } from "../components/common/Skeleton";
import { EmptyState } from "../components/common/EmptyState";
import { ChevronLeftIcon, CreditCardIcon, EditIcon } from "../components/icons/Icons";
import { CardLimitBar } from "../components/cards/CardLimitBar";
import { PagoEmParte } from "../components/cards/PagoEmParte";
import { InstallmentBadge } from "../components/transactions/InstallmentBadge";
import { TransactionDetailModal } from "../components/transactions/TransactionDetailModal";
import { EditAccountModal } from "../components/profile/EditAccountModal";
import { useCategories } from "../hooks/useCategories";
import { useToast } from "../components/ui/Toast";
import { useDataChanged } from "../hooks/useDataChanged";
import { formatDate } from "../lib/format";
import { formatMonthFull, formatMonthShort, getOffsetMonthStr } from "../lib/date";
import { calendarioDaFatura, COR_DA_FATURA, diaEMes, diasAte, ROTULO_DA_FATURA } from "../lib/cards";

/** Quantas faturas passadas o seletor oferece. */
const FATURAS_PASSADAS = 3;

export function CardDetailPage() {
  const { accountId = "" } = useParams();
  const { categoryMap, allCategories } = useCategories();
  const toast = useToast();

  const [searchParams] = useSearchParams();
  const [month, setMonth] = useState<string | undefined>(() => {
    const fatura = searchParams.get("fatura");
    return fatura && /^\d{4}-(0[1-9]|1[0-2])$/.test(fatura) ? fatura : undefined;
  });
  const [detail, setDetail] = useState<CreditCardDetailDTO | null>(null);
  const [account, setAccount] = useState<AccountDTO | null>(null);
  const [editing, setEditing] = useState(false);
  const [selectedTx, setSelectedTx] = useState<TransactionDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [d, accs] = await Promise.all([
        fetchCardDetail(accountId, month),
        fetchAccounts().catch(() => [] as AccountDTO[]),
      ]);
      setDetail(d);
      setAccount(accs.find((a) => a.id === accountId) ?? null);
      setNotFound(false);
    } catch (err: any) {
      if (err?.status === 404) setNotFound(true);
      else toast.error(err?.message || "Não foi possível carregar o cartão.");
    } finally {
      setLoading(false);
    }
  }, [accountId, month]);

  useEffect(() => {
    void load();
  }, [load]);

  useDataChanged(() => void load());

  const card = detail?.card;
  const bill = detail?.bill;

  /** As faturas do seletor: algumas passadas, a fechada, a aberta e as futuras. */
  const meses = useMemo(() => {
    if (!card) return [];
    const aberta = card.openBill.month;
    const passadas = Array.from({ length: FATURAS_PASSADAS + 1 }, (_, i) =>
      getOffsetMonthStr(aberta, -(FATURAS_PASSADAS + 1 - i))
    );
    const futuras = card.upcoming.map((f) => f.month);
    return [...new Set([...passadas, aberta, ...futuras])];
  }, [card]);

  if (notFound) {
    return (
      <EmptyState
        icon={CreditCardIcon}
        title="Cartão não encontrado"
        description="Este cartão não existe mais ou não é uma conta de crédito."
        action={
          <Link to="/cartoes" className="text-sm font-semibold text-primary hover:underline">
            Ver todos os cartões
          </Link>
        }
      />
    );
  }

  const selecionado = month ?? card?.openBill.month;

  return (
    <div className="flex flex-col gap-6 anim-fade-up">
      <div className="flex flex-col gap-3">
        <Link
          to="/cartoes"
          className="inline-flex items-center gap-1 text-xs font-semibold text-text-secondary hover:text-primary w-fit focus-ring rounded"
        >
          <ChevronLeftIcon className="w-3.5 h-3.5" /> Cartões
        </Link>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {card && (
              <InstitutionLogo
                name={card.institutionName}
                imageUrl={card.institutionImageUrl}
                customImageUrl={card.customImageUrl}
                size="md"
              />
            )}
            <div className="min-w-0">
              <h1 className="font-display font-extrabold text-xl md:text-2xl tracking-tight truncate">
                {card?.name ?? "Cartão"}
              </h1>
              {/* As datas da fatura selecionada, já no dia útil — como na lista
                  de cartões —, e não o dia nominal do calendário. */}
              {card && bill && (
                <p className="text-xs text-text-secondary">
                  {diasAte(bill.closingDate) < 0 ? "Fechou" : "Fecha"} {diaEMes(bill.closingDate)}
                  {card.closingDayEstimated ? " (estimado)" : ""} ·{" "}
                  {diasAte(bill.dueDate) < 0 ? "venceu" : "vence"} {diaEMes(bill.dueDate)}
                </p>
              )}
            </div>
          </div>
          {account && (
            <Button
              variant="secondary"
              size="sm"
              iconLeft={<EditIcon className="w-4 h-4" />}
              onClick={() => setEditing(true)}
            >
              <span className="hidden sm:inline">Editar limite</span>
              <span className="sm:hidden">Editar</span>
            </Button>
          )}
        </div>
      </div>

      {loading && !detail ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr]">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : card && bill ? (
        // `grid-cols-1` e `min-w-0`: sem eles a fileira de meses, que rola na
        // horizontal, alarga a coluna até o tamanho dela e a página vaza no
        // celular.
        //
        // No celular a ordem é limite → fatura: a pergunta "quanto ainda posso
        // gastar" vem antes da lista de compras. No desktop, a fatura fica à
        // esquerda e o limite à direita. As próximas faturas moram no painel.
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr] items-start">
          {/* Fatura selecionada */}
          <Card variant="panel" className="order-2 lg:order-1 min-w-0">
            <div
              className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1"
              role="tablist"
              aria-label="Faturas"
            >
              {meses.map((m) => {
                const ativo = m === selecionado;
                const anoDiferente = m.slice(0, 4) !== card.openBill.month.slice(0, 4);
                return (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={ativo}
                    onClick={() => setMonth(m === card.openBill.month ? undefined : m)}
                    className={`tap-target shrink-0 px-3 py-1.5 rounded-chip border text-xs font-semibold transition-colors focus-ring cursor-pointer ${
                      ativo
                        ? "bg-primary text-white border-primary"
                        : "bg-surface border-border text-text-secondary hover:text-text-primary hover:bg-surface-alt"
                    }`}
                  >
                    {formatMonthShort(m)}
                    {anoDiferente ? `/${m.slice(2, 4)}` : ""}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs text-text-secondary">Fatura de {formatMonthFull(bill.month).toLowerCase()}</span>
                <Badge variant={COR_DA_FATURA[bill.status]} size="sm">
                  {ROTULO_DA_FATURA[bill.status]}
                </Badge>
              </div>
              <p className="font-display font-extrabold text-3xl md:text-4xl tracking-tight tnum">
                <Money value={bill.amount} />
              </p>
              <p className="text-xs text-text-secondary">{calendarioDaFatura(bill)}</p>
              <PagoEmParte bill={bill} />
              {(bill.status === "CLOSED" || bill.status === "OPEN") && card.minimumPayment != null && (
                <p className="text-[11px] text-text-secondary">
                  Pagamento mínimo informado pelo banco: <Money value={card.minimumPayment} />
                </p>
              )}
              {bill.status === "PAID" && bill.paidAmount != null && (
                <p className="text-[11px] text-income">
                  Pagamento de <Money value={bill.paidAmount} /> reconhecido.
                </p>
              )}
            </div>

            <div className="flex flex-col">
              <h2 className="font-display font-bold text-sm mb-2">
                {detail!.transactions.length === 0 && bill.projectedInstallments.length === 0
                  ? "Nenhuma compra nesta fatura"
                  : `${detail!.transactions.length} ${detail!.transactions.length === 1 ? "lançamento" : "lançamentos"}`}
              </h2>
              {loading ? (
                <>
                  <TableRowSkeleton />
                  <TableRowSkeleton />
                </>
              ) : (
                <div className="flex flex-col divide-y divide-border">
                  {detail!.transactions.map((tx) => {
                    const cat = tx.categoryId ? categoryMap[tx.categoryId] : null;
                    return (
                      <button
                        key={tx.id}
                        type="button"
                        onClick={() => setSelectedTx(tx)}
                        className="py-3 flex items-center justify-between gap-4 text-left hover:bg-surface-alt/60 -mx-2 px-2 rounded-tile focus-ring cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <CategoryTile icon={cat?.icon} colorKey={cat?.colorKey} size="md" />
                          <div className="min-w-0">
                            <p className="font-semibold text-xs md:text-sm text-text-primary truncate">
                              {tx.description}
                            </p>
                            <span className="text-xs text-text-secondary flex items-center gap-1.5 flex-wrap">
                              {tx.categoryName || "Sem categoria"} <span aria-hidden="true">·</span>{" "}
                              {formatDate(tx.date)}
                              <InstallmentBadge transaction={tx} />
                            </span>
                          </div>
                        </div>
                        <span
                          className={`font-display font-bold text-xs md:text-sm shrink-0 tnum ${
                            tx.type === "INCOME" ? "text-income" : "text-expense"
                          }`}
                        >
                          {tx.type === "INCOME" ? "+ " : "- "}
                          <Money value={tx.amount} />
                        </span>
                      </button>
                    );
                  })}
                  {/* A parcela que o banco já cobra nesta fatura mas o conector
                      ainda não mandou: ela já está no valor acima, e sem esta
                      linha a soma da lista não bateria com ele. */}
                  {bill.projectedInstallments.map((p) => (
                    <div
                      key={`${p.description}-${p.installmentIndex}`}
                      className="py-3 flex items-center justify-between gap-4 -mx-2 px-2 opacity-80"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-xs md:text-sm text-text-primary truncate">
                          {p.description}
                        </p>
                        <span className="text-xs text-text-secondary flex items-center gap-1.5">
                          <Badge variant="neutral" size="sm">
                            {p.installmentIndex}/{p.installmentTotal}
                          </Badge>
                          prevista — o banco ainda não enviou esta parcela
                        </span>
                      </div>
                      <span className="font-display font-bold text-xs md:text-sm shrink-0 tnum text-expense">
                        - <Money value={p.amount} />
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <Card variant="widget" title="Limite" className="order-1 lg:order-2 min-w-0">
            {card.limit ? (
              <CardLimitBar limit={card.limit} />
            ) : (
              <div className="flex flex-col gap-3">
                <p className="text-xs text-text-secondary">
                  O banco não informa o limite deste cartão. Cadastre o seu para ver quanto
                  está usado e receber aviso quando passar de 80%.
                </p>
                {account && (
                  <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                    Cadastrar limite
                  </Button>
                )}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      <TransactionDetailModal
        transaction={selectedTx}
        categories={allCategories}
        onClose={() => setSelectedTx(null)}
        onUpdated={() => void load()}
        onReload={() => void load()}
      />

      <EditAccountModal
        account={editing ? account : null}
        onClose={() => setEditing(false)}
        onSaved={() => void load()}
      />
    </div>
  );
}
