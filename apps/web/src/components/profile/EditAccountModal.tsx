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

export function EditAccountModal({ account, onClose, onSaved }: EditAccountModalProps) {
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("CHECKING");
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
    setLimit(account.customCreditLimit ?? account.creditLimit ?? 0);
  }, [account]);

  if (!account) return null;

  const isCredit = type === "CREDIT";
  const limiteDoBanco = account.creditLimit;
  const limiteManual = limit > 0 && limit !== limiteDoBanco ? limit : null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!account) return;

    try {
      setSaving(true);
      const atualizada = await updateAccount(account.id, {
        // Vazio limpa o apelido e devolve o nome que vem do banco.
        name: name.trim() || null,
        // Escolher de volta o tipo que a Pluggy derivou é apagar a customização,
        // e não gravá-la: assim a conta volta a acompanhar o banco se ele mudar.
        customType: type === account.originalType ? null : type,
        ...(isCredit && { customCreditLimit: limiteManual }),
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

        {/* As datas da fatura vêm do banco: do cartão, só o limite é editável. */}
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
