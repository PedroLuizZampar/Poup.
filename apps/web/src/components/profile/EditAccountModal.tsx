import React, { useState, useEffect, FormEvent } from "react";
import type { AccountDTO, AccountType } from "@poup/shared";
import { updateAccount } from "../../lib/api";
import { ACCOUNT_TYPE_OPTIONS } from "../../lib/accounts";
import { Modal } from "../ui/Modal";
import { Field } from "../ui/Field";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { CurrencyInput } from "../ui/CurrencyInput";
import { formatCurrency } from "../../lib/format";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";

export interface EditAccountModalProps {
  account: AccountDTO | null;
  onClose: () => void;
  onSaved: (account: AccountDTO) => void;
}

/** O que o formulário assume quando a conta ainda não tem dia cadastrado. */
const DIA_PADRAO = 10;

export function EditAccountModal({ account, onClose, onSaved }: EditAccountModalProps) {
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("CHECKING");
  const [dueDay, setDueDay] = useState<string>(String(DIA_PADRAO));
  /** Vazio = estimativa do app (uma semana antes do vencimento). */
  const [closingDay, setClosingDay] = useState<string>("");
  /**
   * O limite que vale, já preenchido: o digitado, ou o que o banco informa.
   * Salvar igual ao do banco (ou zerado) não grava limite manual — a conta
   * continua acompanhando o banco quando ele mudar o limite.
   */
  const [limit, setLimit] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!account) return;
    setName(account.customName ?? "");
    setType(account.type);
    // Nunca vazio: o campo é obrigatório em cartão, e um formulário que abre em
    // branco convida a salvar em branco.
    setDueDay(String(account.creditCardDueDay ?? DIA_PADRAO));
    setClosingDay(account.creditCardClosingDay ? String(account.creditCardClosingDay) : "");
    setLimit(account.customCreditLimit ?? account.creditLimit ?? 0);
  }, [account]);

  if (!account) return null;

  const isCredit = type === "CREDIT";
  const diaNumerico = Number(dueDay);
  const diaInvalido =
    isCredit && (!Number.isInteger(diaNumerico) || diaNumerico < 1 || diaNumerico > 31);
  const fechamentoNumerico = closingDay.trim() === "" ? null : Number(closingDay);
  const fechamentoInvalido =
    isCredit &&
    fechamentoNumerico !== null &&
    (!Number.isInteger(fechamentoNumerico) || fechamentoNumerico < 1 || fechamentoNumerico > 31);
  const invalido = diaInvalido || fechamentoInvalido;
  const limiteDoBanco = account.creditLimit;
  const limiteManual = limit > 0 && limit !== limiteDoBanco ? limit : null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!account || invalido) return;

    try {
      setSaving(true);
      const atualizada = await updateAccount(account.id, {
        // Vazio limpa o apelido e devolve o nome que vem do banco.
        name: name.trim() || null,
        // Escolher de volta o tipo que a Pluggy derivou é apagar a customização,
        // e não gravá-la: assim a conta volta a acompanhar o banco se ele mudar.
        customType: type === account.originalType ? null : type,
        ...(isCredit && {
          creditCardDueDay: diaNumerico,
          creditCardClosingDay: fechamentoNumerico,
          customCreditLimit: limiteManual,
        }),
      });
      toast.success("Conta atualizada.");
      onSaved(atualizada);
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Erro ao atualizar a conta.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen={!!account}
      onClose={onClose}
      title="Editar conta"
      maxWidth="sm"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="edit-account-form"
            variant="primary"
            size="sm"
            loading={saving}
            disabled={invalido}
          >
            Salvar
          </Button>
        </>
      }
    >
      <form id="edit-account-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        {/* O `hint` do Field é renderizado na mesma linha do rótulo, alinhado à
            direita: cabe uma palavra, não uma frase. Explicação mais longa vai
            num <p> abaixo do campo. */}
        <Field id="account-name" label="Nome da conta" hint="Opcional">
          <Input
            id="account-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={account.originalName}
            maxLength={80}
          />
          <p className="text-[11px] text-text-secondary">
            Em branco, volta a "{account.originalName}".
          </p>
        </Field>

        <Field id="account-type" label="Tipo">
          <Select
            id="account-type"
            value={type}
            onChange={setType}
            options={ACCOUNT_TYPE_OPTIONS}
            aria-label="Tipo da conta"
          />
          <p className="text-[11px] text-text-secondary">
            O banco não informa cartão de débito. Se esta é a conta do seu cartão de
            débito, marque aqui.
          </p>
        </Field>

        {/* Só cartão de crédito tem fatura, e aí o dia não pode faltar: é ele
            que transforma o mês da parcela numa data de vencimento. */}
        {isCredit && (
          <Field
            id="account-due-day"
            label="Dia de vencimento da fatura"
            required
            error={diaInvalido ? "Informe um dia entre 1 e 31." : undefined}
          >
            <Input
              id="account-due-day"
              type="number"
              min={1}
              max={31}
              required
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value)}
              hasError={diaInvalido}
            />
            <p className="text-[11px] text-text-secondary">
              É a partir daqui que o app calcula o vencimento de cada parcela.
            </p>
          </Field>
        )}

        {isCredit && (
          <Field
            id="account-closing-day"
            label="Dia de fechamento da fatura"
            hint="Opcional"
            error={fechamentoInvalido ? "Informe um dia entre 1 e 31." : undefined}
          >
            <Input
              id="account-closing-day"
              type="number"
              min={1}
              max={31}
              value={closingDay}
              onChange={(e) => setClosingDay(e.target.value)}
              placeholder="Uma semana antes do vencimento"
              hasError={fechamentoInvalido}
            />
            <p className="text-[11px] text-text-secondary">
              Decide qual fatura está aberta e em qual delas cai cada compra. Em branco, o
              app estima uma semana antes do vencimento.
            </p>
          </Field>
        )}

        {isCredit && (
          <Field
            id="account-credit-limit"
            label="Limite do cartão"
            hint={limiteManual !== null ? "Definido por você" : limiteDoBanco != null ? "Do banco" : "Opcional"}
          >
            <CurrencyInput id="account-credit-limit" value={limit} onChange={setLimit} placeholder="0,00" />
            <p className="text-[11px] text-text-secondary">
              {limiteDoBanco == null
                ? "Seu banco não informa o limite. Preencha para acompanhar quanto dele está usado."
                : limiteManual !== null
                  ? `O banco informa ${formatCurrency(limiteDoBanco)}; vale o valor acima enquanto ele estiver diferente.`
                  : "É o limite que o banco informa, e acompanha o banco se ele mudar. Altere só se quiser usar outro valor."}
            </p>
            {limiteDoBanco != null && limiteManual !== null && (
              <button
                type="button"
                onClick={() => setLimit(limiteDoBanco)}
                className="self-start text-xs font-semibold text-primary hover:underline focus-ring rounded cursor-pointer"
              >
                Usar o do banco ({formatCurrency(limiteDoBanco)})
              </button>
            )}
          </Field>
        )}
      </form>
    </Modal>
  );
}
