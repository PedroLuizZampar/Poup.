-- Limite e fechamento do cartao. As tres primeiras o sync reescreve a partir do
-- `creditData` da Pluggy; o dia de fechamento e o limite manual sao do usuario.
ALTER TABLE "Account" ADD COLUMN     "availableCreditLimit" DECIMAL(14,2),
ADD COLUMN     "creditCardClosingDay" INTEGER,
ADD COLUMN     "creditLimit" DECIMAL(14,2),
ADD COLUMN     "customCreditLimit" DECIMAL(14,2),
ADD COLUMN     "minimumPayment" DECIMAL(14,2);
