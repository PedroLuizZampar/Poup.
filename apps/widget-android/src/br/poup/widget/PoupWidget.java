package br.poup.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import java.util.TimeZone;
import org.json.JSONException;

/** Desenha o widget. Não faz rede: isso é do {@link AtualizacaoJob}. */
public class PoupWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) desenhar(c, m, id, false);
        AtualizacaoJob.agendar(c);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle opcoes) {
        desenhar(c, m, id, false);
    }

    static int[] ids(Context c) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, PoupWidget.class));
    }

    static void desenharTodos(Context c, boolean atualizando) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : ids(c)) desenhar(c, m, id, atualizando);
    }

    private static void desenhar(Context c, AppWidgetManager m, int id, boolean atualizando) {
        m.updateAppWidget(id, montar(c, m.getAppWidgetOptions(id), atualizando));
    }

    private static RemoteViews montar(Context c, Bundle opcoes, boolean atualizando) {
        Cofre cofre = new Cofre(c);
        if (!cofre.conectado()) return vazio(c, c.getString(R.string.conectar_toque));

        String json = cofre.resposta();
        Resumo r;
        try {
            if (json == null) return vazio(c, c.getString(R.string.conectar_toque));
            r = Resumo.ler(json);
        } catch (JSONException e) {
            return vazio(c, "Atualizando…"); // resposta guardada por uma versão anterior
        }

        // Em pé, a célula tem a largura mínima e a altura máxima informadas.
        int largura = opcoes.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int altura = opcoes.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        if (largura <= 0) largura = 250;
        if (altura <= 0) altura = 110;
        float escala = Math.max(1f, c.getResources().getConfiguration().fontScale);

        boolean estreito = largura < 240 * Math.min(escala, 1.3f);
        boolean alto = altura >= 250 * escala;
        int layout = estreito ? R.layout.widget_compacto : alto ? R.layout.widget_grande : R.layout.widget_medio;
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        boolean oculto = cofre.oculto();
        long agora = System.currentTimeMillis();

        cabecalho(c, v, cofre, atualizando, oculto, agora, largura);

        if (alto && !estreito) {
            grande(c, v, r, oculto, agora, largura, altura, escala);
            return v;
        }

        String saldo = Textos.dinheiro(r.saldoTotal, oculto);
        // Sobra do saldo: a largura menos as margens e, fora do compacto, a coluna da direita.
        float espaco = estreito ? largura - 32 : largura - 44 - 105 * escala;
        v.setTextViewText(R.id.saldo, saldo);
        v.setTextViewTextSize(R.id.saldo, TypedValue.COMPLEX_UNIT_SP, Textos.corpo(saldo, espaco, escala, 11, estreito ? 26 : 28));
        v.setTextViewText(R.id.saldo_mes, "No mês: " + Textos.dinheiro(r.saldoDoMes, oculto));
        v.setViewVisibility(R.id.saldo_mes, altura >= 108 * escala ? View.VISIBLE : View.GONE);
        if (estreito) return v;

        v.setTextViewText(R.id.entradas, Textos.dinheiro(r.entradas, oculto));
        v.setTextViewText(R.id.saidas, Textos.dinheiro(r.saidas, oculto));
        fatura(v, r, oculto, agora, altura >= 150 * escala);
        return v;
    }

    private static void cabecalho(Context c, RemoteViews v, Cofre cofre, boolean atualizando, boolean oculto, long agora, int largura) {
        String problema = atualizando ? null : cofre.problema();
        String idade = Textos.idade(cofre.quando(), agora, TimeZone.getDefault());
        v.setViewVisibility(R.id.situacao, problema == null ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.problema, problema == null ? View.GONE : View.VISIBLE);
        v.setTextViewText(R.id.situacao, largura < 150 ? "" : atualizando ? "Atualizando…" : idade);
        v.setTextViewText(R.id.problema, problema == null ? "" : largura < 240 ? problema : problema + " · " + idade);

        v.setImageViewResource(R.id.ocultar, oculto ? R.drawable.ic_olho_fechado : R.drawable.ic_olho);
        v.setOnClickPendingIntent(R.id.ocultar, AcoesReceiver.intencao(c, AcoesReceiver.OCULTAR));
        v.setOnClickPendingIntent(R.id.atualizar, AcoesReceiver.intencao(c, AcoesReceiver.ATUALIZAR));

        // Token recusado se resolve na tela de conexão; o resto abre o Poup.
        Intent abrir = "Token inválido".equals(problema)
                ? new Intent(c, ConfigActivity.class)
                : new Intent(Intent.ACTION_VIEW, Uri.parse(cofre.origem()));
        v.setOnClickPendingIntent(android.R.id.background, tela(c, abrir));
    }

    private static void fatura(RemoteViews v, Resumo r, boolean oculto, long agora, boolean cabe) {
        if (r.proxima == null || !cabe) {
            v.setViewVisibility(R.id.fatura, View.GONE);
            return;
        }
        int dias = Textos.diasAte(r.proxima.vencimento, agora);
        String texto = Textos.vencimento(r.proxima.cartao, dias);
        boolean urgente = dias <= 3;
        v.setViewVisibility(R.id.fatura, View.VISIBLE);
        v.setViewVisibility(R.id.fatura_texto, urgente ? View.GONE : View.VISIBLE);
        v.setViewVisibility(R.id.fatura_alerta, urgente ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.fatura_texto, texto);
        v.setTextViewText(R.id.fatura_alerta, texto);
        v.setTextViewText(R.id.fatura_valor, Textos.dinheiro(r.proxima.restante, oculto));
    }

    /** O cofrinho, os cartões e os orçamentos. */
    private static void grande(Context c, RemoteViews v, Resumo r, boolean oculto, long agora,
            int largura, int altura, float escala) {
        v.setTextViewText(R.id.saldo, Textos.dinheiro(r.saldoTotal, oculto));
        v.setTextViewText(R.id.entradas, Textos.dinheiro(r.entradas, oculto));
        v.setTextViewText(R.id.saidas, Textos.dinheiro(r.saidas, oculto));

        // Partes fixas: 48 dp de margens e cabeçalho, mais o trio de valores.
        float livre = altura - 48 - 8 - 34 * escala;
        float alturaCartao = 12 + 57 + 41 * escala;
        boolean cartoes = !r.cartoes.isEmpty() && livre - alturaCartao >= 130;
        if (cartoes) {
            livre -= alturaCartao;
            if (r.cartoes.size() > 2) livre -= 4 + 14 * escala;
        } else if (r.proxima != null) {
            livre -= 8 + 14 * escala;
        }
        fatura(v, r, oculto, agora, !cartoes);
        cartoes(c, v, r, oculto, agora, cartoes, largura, escala);
        float titulo = 12 + 14 * escala;
        int n = Textos.orcamentosQueCabem(livre, titulo, r.orcamentos.size());
        orcamentos(c, v, r, n);
        if (n > 0) livre -= titulo + n * 28;

        // O desenho cabe inteiro na caixa; o texto mede pela largura que ele terá.
        float desenho = Math.min(largura - 32, livre * Cofrinho.PROPORCAO);
        String sobra = Textos.dinheiro(r.saldoDoMes, oculto);
        v.setImageViewBitmap(R.id.cofre_nivel, Cofrinho.nivel(c, Textos.nivel(r.entradas, r.saldoDoMes)));
        v.setTextViewText(R.id.sobra, sobra);
        v.setTextViewTextSize(R.id.sobra, TypedValue.COMPLEX_UNIT_SP, Textos.corpo(sobra, desenho * 0.56f, escala, 12, 34));
        v.setTextViewText(R.id.sobra_rotulo, r.saldoDoMes < 0 ? "além do que entrou" : "sobram neste mês");
        v.setViewVisibility(R.id.sobra_rotulo, desenho >= 190 * escala ? View.VISIBLE : View.GONE);
        float densidade = c.getResources().getDisplayMetrics().density;
        int descer = Math.round(desenho / Cofrinho.PROPORCAO * 0.16f * densidade);
        v.setViewPadding(R.id.cofre_texto, 0, descer, 0, 0);
    }

    private static void cartoes(Context c, RemoteViews v, Resumo r, boolean oculto, long agora,
            boolean mostrar, int largura, float escala) {
        int n = mostrar ? Math.min(2, r.cartoes.size()) : 0;
        v.removeAllViews(R.id.cartoes);
        v.setViewVisibility(R.id.cartoes, n > 0 ? View.VISIBLE : View.GONE);
        for (Resumo.Cartao k : r.cartoes.subList(0, n)) {
            RemoteViews b = new RemoteViews(c.getPackageName(), R.layout.widget_cartao);
            b.setTextViewText(R.id.cartao_nome, Textos.nomeDoCartao(k.nome));
            // No bloco de meia largura não cabe "Fatura aberta" junto do prazo.
            int dias = k.vencimento == null ? Integer.MAX_VALUE : Textos.diasAte(k.vencimento, agora);
            String prazo = n == 1 || k.vencimento == null
                    ? Textos.fatura(k.fechada, k.vencimento, agora)
                    : Textos.vencimento("", dias).trim();
            b.setTextViewText(R.id.cartao_vencimento, prazo);
            if (dias <= 3) b.setTextColor(R.id.cartao_vencimento, 0xFFF2D29A); // o bloco é escuro nos dois temas
            String valor = Textos.dinheiro(k.valor, oculto);
            b.setTextViewText(R.id.cartao_valor, valor);
            float espaco = n == 1 ? (largura - 60) * 0.55f : (largura - 32) / 2f - 32;
            b.setTextViewTextSize(R.id.cartao_valor, TypedValue.COMPLEX_UNIT_SP, Textos.corpo(valor, espaco, escala, 12, 22));
            b.setViewVisibility(R.id.cartao_limite, n == 1 && k.temLimite ? View.VISIBLE : View.GONE);
            b.setTextViewText(R.id.cartao_limite, oculto
                    ? Math.round(k.limiteUsado) + "% do limite"
                    : Textos.dinheiro(k.limiteLivre) + " livres");
            b.setViewVisibility(R.id.cartao_barra, k.temLimite ? View.VISIBLE : View.INVISIBLE);
            b.setProgressBar(R.id.cartao_barra, 100, porcento(k.limiteUsado), false);
            v.addView(R.id.cartoes, b);
        }

        int resto = r.cartoes.size() - n;
        boolean mais = mostrar && resto > 0;
        v.setViewVisibility(R.id.cartoes_mais, mais ? View.VISIBLE : View.GONE);
        if (mais) {
            double soma = 0;
            for (Resumo.Cartao k : r.cartoes.subList(n, r.cartoes.size())) soma += k.valor;
            v.setTextViewText(R.id.cartoes_mais, "Mais " + resto + (resto == 1 ? " cartão: " : " cartões: ")
                    + Textos.dinheiro(soma, oculto));
        }
    }

    private static void orcamentos(Context c, RemoteViews v, Resumo r, int n) {
        v.removeAllViews(R.id.orcamentos);
        v.setViewVisibility(R.id.orcamentos_cabeca, n > 0 ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.orcamentos_alerta, Textos.orcamentos(r.estourados, r.emAlerta));
        for (Resumo.Orcamento q : r.orcamentos.subList(0, n)) {
            RemoteViews linha = new RemoteViews(c.getPackageName(), R.layout.widget_orcamento);
            linha.setTextViewText(R.id.orc_nome, q.categoria);
            linha.setTextViewText(R.id.orc_valor, Math.round(q.percentual) + "%");
            int qual = "exceeded".equals(q.status) ? R.id.orc_barra_estourado
                    : "warning".equals(q.status) ? R.id.orc_barra_alerta : R.id.orc_barra_ok;
            linha.setViewVisibility(qual, View.VISIBLE);
            linha.setProgressBar(qual, 100, porcento(q.percentual), false);
            v.addView(R.id.orcamentos, linha);
        }
    }

    private static int porcento(double p) {
        return (int) Math.max(0, Math.min(100, Math.round(p)));
    }

    private static RemoteViews vazio(Context c, String texto) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_vazio);
        v.setTextViewText(R.id.vazio_texto, texto);
        v.setOnClickPendingIntent(android.R.id.background, tela(c, new Intent(c, ConfigActivity.class)));
        return v;
    }

    private static PendingIntent tela(Context c, Intent i) {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
