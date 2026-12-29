package br.poup.widget;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** Formatação e contas de data. Sem Android aqui: é testável na JVM. */
final class Textos {
    static final String OCULTO = "R$ ••••";
    /** O servidor conta "hoje" em Brasília; o widget segue a mesma régua. */
    private static final TimeZone BRASILIA = TimeZone.getTimeZone("America/Sao_Paulo");
    private static final long DIA = 86400000L;

    private Textos() {}

    /** `- R$ 1.234,56`, como o `formatCurrency` do app. À mão, para não variar com a versão do Android. */
    static String dinheiro(double v) {
        BigDecimal d = BigDecimal.valueOf(v).setScale(2, RoundingMode.HALF_UP);
        String[] p = d.abs().toPlainString().split("\\.");
        StringBuilder s = new StringBuilder(p[0]);
        for (int i = s.length() - 3; i > 0; i -= 3) s.insert(i, '.');
        return (d.signum() < 0 ? "- " : "") + "R$ " + s + "," + p[1];
    }

    static String dinheiro(double v, boolean oculto) {
        return oculto ? OCULTO : dinheiro(v);
    }

    /** `2027-01-05` vira `05/01`. */
    static String diaMes(String data) {
        return data == null || data.length() < 10
                ? ""
                : data.substring(8, 10) + "/" + data.substring(5, 7);
    }

    /**
     * Dias de hoje até a data. Refeito aqui, e não lido de `diasParaVencer`,
     * porque sem internet o widget mostra uma resposta guardada, e ela envelhece.
     */
    static int diasAte(String data, long agora) {
        try {
            SimpleDateFormat dia = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            dia.setTimeZone(BRASILIA);
            String hoje = dia.format(new Date(agora));
            SimpleDateFormat utc = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            utc.setTimeZone(TimeZone.getTimeZone("UTC"));
            return (int) ((utc.parse(data).getTime() - utc.parse(hoje).getTime()) / DIA);
        } catch (ParseException e) {
            return Integer.MAX_VALUE;
        }
    }

    static String vencimento(String cartao, int dias) {
        if (dias == Integer.MAX_VALUE) return cartao;
        if (dias < -1) return cartao + " venceu há " + -dias + " dias";
        if (dias == -1) return cartao + " venceu ontem";
        if (dias == 0) return cartao + " vence hoje";
        if (dias == 1) return cartao + " vence amanhã";
        return cartao + " vence em " + dias + " dias";
    }

    /** Hora se for de hoje, senão o dia: um número velho precisa parecer velho. */
    static String idade(long quando, long agora, TimeZone fuso) {
        SimpleDateFormat dia = new SimpleDateFormat("dd/MM", Locale.US);
        SimpleDateFormat hora = new SimpleDateFormat("HH:mm", Locale.US);
        dia.setTimeZone(fuso);
        hora.setTimeZone(fuso);
        String d = dia.format(new Date(quando));
        return d.equals(dia.format(new Date(agora))) ? hora.format(new Date(quando)) : d;
    }

    static String orcamentos(int estourados, int emAlerta) {
        StringBuilder s = new StringBuilder();
        if (estourados > 0) s.append(estourados).append(estourados == 1 ? " estourado" : " estourados");
        if (estourados > 0 && emAlerta > 0) s.append(", ");
        if (emAlerta > 0) s.append(emAlerta).append(" em alerta");
        return s.toString();
    }

    /** Sem centavos, para caber dois valores na linha: `R$ 412 de R$ 500`. */
    static String gastoDe(double gasto, double limite, double percentual, boolean oculto) {
        if (oculto) return Math.round(percentual) + "%";
        return inteiro(gasto) + " de " + inteiro(limite);
    }

    private static String inteiro(double v) {
        String s = dinheiro(Math.round(v));
        return s.substring(0, s.length() - 3);
    }

    /**
     * Quantas linhas cabem de cada lista do widget alto: { cartões, orçamentos, transações }.
     * Orçamentos levam até metade do espaço (e 3 linhas, se houver); as transações
     * ficam com o resto, porque são a lista que nunca acaba.
     */
    static int[] linhas(float livre, float titulo, int cartoes, int orcamentos, int transacoes) {
        int[] n = new int[3];
        // Com um cartão só, a linha da próxima fatura já diz tudo.
        if (cartoes > 1) {
            n[0] = cabem(livre, titulo, LINHA, Math.min(cartoes, 4));
            if (n[0] > 0) livre -= titulo + n[0] * LINHA;
        }
        int teto = Math.max(3, (int) (livre / 2 / LINHA_ORCAMENTO));
        n[1] = cabem(livre, titulo, LINHA_ORCAMENTO, Math.min(orcamentos, teto));
        if (n[1] > 0) livre -= titulo + n[1] * LINHA_ORCAMENTO;
        n[2] = cabem(livre, titulo, LINHA, transacoes);
        return n;
    }

    /** Alturas em dp de widget_cartao, widget_transacao e widget_orcamento. */
    private static final int LINHA = 28;
    private static final int LINHA_ORCAMENTO = 36;

    private static int cabem(float livre, float titulo, int linha, int quantas) {
        return Math.max(0, Math.min(quantas, (int) ((livre - titulo) / linha)));
    }

    /** Maior corpo de letra (sp) em que o texto cabe na largura, já com a letra grande do sistema. */
    static float corpo(String texto, float larguraDp, float escala, float min, float max) {
        float porLetra = 0.56f * escala * texto.length();
        return Math.max(min, Math.min(max, larguraDp / porLetra));
    }

    /** Aceita o que a pessoa colar (com https, com caminho) e devolve só `https://host`. Null se não der. */
    static String origem(String digitado) {
        String s = digitado.trim();
        if (s.isEmpty()) return null;
        if (!s.contains("://")) s = "https://" + s;
        try {
            URI u = new URI(s);
            String host = u.getHost();
            // http:// não é "corrigido" em silêncio nem aceito: o token iria aberto.
            if (!"https".equalsIgnoreCase(u.getScheme()) || host == null || !host.contains(".")) return null;
            if (u.getUserInfo() != null) return null;
            return "https://" + host.toLowerCase(Locale.US) + (u.getPort() > 0 ? ":" + u.getPort() : "");
        } catch (java.net.URISyntaxException e) {
            return null;
        }
    }
}
