-- Aplicação e resgate da poupança com o sinal da própria poupança.
--
-- O extrato da poupança do Inter vem do ponto de vista da conta corrente:
-- "Aplicação Poupança" chegava como despesa e "Resgate Poupança" como receita.
-- O sync passou a corrigir isso (`direcaoNaConta`), mas só reescreve as linhas
-- dentro da janela de busca — as antigas ficariam com o sinal trocado.
--
-- Mesma regra do código: só contas SAVINGS, e só o que a descrição diz ser
-- aplicação ou resgate. `\m` é início de palavra no regex do Postgres; "aplic" e
-- "resgat" não têm acento, então `lower` basta.
UPDATE "Transaction" t
SET "type" = 'INCOME'
FROM "Account" a
WHERE t."accountId" = a."id"
  AND a."type" = 'SAVINGS'
  AND t."type" = 'EXPENSE'
  AND lower(t."description") ~ '\maplic';

UPDATE "Transaction" t
SET "type" = 'EXPENSE'
FROM "Account" a
WHERE t."accountId" = a."id"
  AND a."type" = 'SAVINGS'
  AND t."type" = 'INCOME'
  AND lower(t."description") ~ '\mresgat';
