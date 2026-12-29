package br.poup.widget;

import java.util.TimeZone;

/** Testes na JVM, sem dependência: `build.sh` roda antes de empacotar. */
public class Testes {
    private static int n;

    private static void igual(Object esperado, Object veio) {
        n++;
        if (esperado == null ? veio != null : !esperado.equals(veio))
            throw new AssertionError("teste " + n + ": esperava <" + esperado + ">, veio <" + veio + ">");
    }

    public static void main(String[] a) throws Exception {
        igual("R$ 0,00", Textos.dinheiro(0));
        igual("R$ 999,90", Textos.dinheiro(999.9));
        igual("R$ 1.234,56", Textos.dinheiro(1234.56));
        igual("- R$ 1.234.567,80", Textos.dinheiro(-1234567.8));
        igual("R$ 0,00", Textos.dinheiro(-0.001));
        igual(Textos.OCULTO, Textos.dinheiro(10, true));

        long agora = 1798509600000L; // 2026-12-29T02:00Z = 28/12 às 23h em Brasília
        igual(0, Textos.diasAte("2026-12-28", agora));
        igual(8, Textos.diasAte("2027-01-05", agora));
        igual(-2, Textos.diasAte("2026-12-26", agora));
        igual("Nubank vence hoje", Textos.vencimento("Nubank", 0));
        igual("Nubank vence amanhã", Textos.vencimento("Nubank", 1));
        igual("Nubank venceu há 2 dias", Textos.vencimento("Nubank", -2));
        igual("05/01", Textos.diaMes("2027-01-05"));
        igual("", Textos.diaMes(null));

        TimeZone br = TimeZone.getTimeZone("America/Sao_Paulo");
        igual("22:00", Textos.idade(agora - 3600000L, agora, br));
        igual("27/12", Textos.idade(agora - 86400000L, agora, br));

        igual("", Textos.orcamentos(0, 0));
        igual("1 estourado, 2 em alerta", Textos.orcamentos(1, 2));

        igual("https://poup.exemplo.com", Textos.origem(" https://Poup.exemplo.com/perfil?x=1 "));
        igual("https://poup.exemplo.com", Textos.origem("poup.exemplo.com"));
        igual(null, Textos.origem("http://poup.exemplo.com"));
        igual(null, Textos.origem("https://a@poup.exemplo.com"));
        igual(null, Textos.origem("poup"));

        // O exemplo de docs/WIDGETS.md.
        Resumo r = Resumo.ler(Resumo.juntar("{\"atualizadoEm\":\"2026-12-28T23:50:00.000Z\",\"saldoTotal\":1234.56,"
                + "\"mes\":{\"mes\":\"2026-12\",\"entradas\":4000,\"saidas\":2750.3,\"saldo\":1249.7,\"taxaDePoupanca\":31.2},"
                + "\"cartoes\":{\"totalFaturasAbertas\":980.4,\"totalAPagar\":1500,"
                + "\"proximoVencimento\":{\"cartao\":\"Nubank\",\"restante\":1500,\"vencimento\":\"2027-01-05\"},"
                + "\"itens\":[{\"id\":\"x\",\"nome\":\"Nubank\",\"faturaAberta\":980.4,\"vencimento\":\"2027-02-05\",\"limiteDisponivel\":null},"
                + "{\"id\":\"y\",\"nome\":\"Inter\",\"faturaAberta\":0,\"vencimento\":null,\"limiteDisponivel\":null}]},"
                + "\"orcamentos\":{\"estourados\":1,\"emAlerta\":2}}",
                "{\"cartoes\":[{\"nome\":\"Inter\",\"limite\":null,\"faturaAberta\":{\"valor\":50,\"restante\":50,\"vencimento\":null},\"faturaFechada\":null},{\"nome\":\"Nubank\",\"limite\":{\"total\":5000,\"usado\":1500,\"disponivel\":3500,\"percentualUsado\":30},\"faturaAberta\":{\"valor\":980.4,\"restante\":980.4,\"vencimento\":\"2027-02-05\"},\"faturaFechada\":{\"valor\":1500,\"restante\":1200,\"vencimento\":\"2027-01-05\"}}]}",
                "{\"orcamentos\":[{\"categoria\":\"Lazer\",\"limite\":200,\"gasto\":50,\"percentual\":25,\"status\":\"ok\"},{\"categoria\":\"Mercado\",\"limite\":1000,\"gasto\":1120.6,\"percentual\":112.1,\"status\":\"exceeded\"}]}"));
        igual(1234.56, r.saldoTotal);
        igual("Nubank", r.proxima.cartao);
        igual(2, r.cartoes.size());
        igual(null, r.cartoes.get(1).vencimento); // sem vencimento vai para o fim
        igual("Nubank", r.cartoes.get(0).nome);
        igual(true, r.cartoes.get(0).fechada);
        igual(1200.0, r.cartoes.get(0).valor);
        igual(false, r.cartoes.get(1).temLimite);
        igual("Mercado", r.orcamentos.get(0).categoria);

        igual(0.31f, Math.round(Textos.nivel(4000, 1249.7) * 100) / 100f);
        igual(0f, Textos.nivel(1000, -50));
        igual(0f, Textos.nivel(0, 10));

        igual("Fatura aberta, vence em 8 dias", Textos.fatura(false, "2027-01-05", agora));
        igual("Inter", Textos.nomeDoCartao("Inter Cartão de Crédito"));
        igual("Cartão de Crédito", Textos.nomeDoCartao("Cartão de Crédito"));
        igual("Fatura fechada", Textos.fatura(true, null, agora));

        igual(5, Textos.orcamentosQueCabem(480, 26, 9));
        igual(2, Textos.orcamentosQueCabem(480, 26, 2));
        igual(0, Textos.orcamentosQueCabem(200, 26, 9));

        r = Resumo.ler(Resumo.juntar("{\"atualizadoEm\":\"x\",\"saldoTotal\":-5,\"mes\":{\"entradas\":0,\"saidas\":0,\"saldo\":0},"
                + "\"cartoes\":{\"proximoVencimento\":null,\"itens\":[]},\"orcamentos\":{\"estourados\":0,\"emAlerta\":0}}",
                "{\"cartoes\":[]}", "{\"orcamentos\":[]}"));
        igual(null, r.proxima);
        System.out.println(n + " testes ok");
    }
}
