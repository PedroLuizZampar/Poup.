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
            return vazio(c, c.getString(R.string.conectar_toque));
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
        if (alto) detalhes(c, v, r, oculto, altura, escala);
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

    private static void detalhes(Context c, RemoteViews v, Resumo r, boolean oculto, int altura, float escala) {
        // Com os valores ocultos o percentual também sai: ele conta a mesma história.
        boolean barra = r.entradas > 0 && !oculto;
        v.setViewVisibility(R.id.gasto, barra ? View.VISIBLE : View.GONE);
        if (barra) {
            int pct = (int) Math.round(r.saidas / r.entradas * 100);
            v.setProgressBar(R.id.gasto_barra, 100, Math.max(0, Math.min(100, pct)), false);
            v.setTextViewText(R.id.gasto_texto, "Saiu " + pct + "% do que entrou no mês");
        }

        // O que sobra das partes fixas: 58 dp de margens e cabeçalho, 66 de saldo
        // e, quando aparecem, a barra do mês e a próxima fatura.
        float livre = altura - 58 - 66 * escala
                - (barra ? 22 + 14 * escala : 0)
                - (r.proxima != null ? 8 + 14 * escala : 0);
        int[] n = Textos.linhas(livre, 12 + 15 * escala, r.cartoes.size(), r.orcamentos.size(), r.transacoes.size());
        String pacote = c.getPackageName();

        v.removeAllViews(R.id.cartoes);
        v.setViewVisibility(R.id.cartoes_titulo, n[0] > 0 ? View.VISIBLE : View.GONE);
        for (Resumo.Cartao k : r.cartoes.subList(0, n[0])) {
            RemoteViews linha = new RemoteViews(pacote, R.layout.widget_cartao);
            linha.setTextViewText(R.id.cartao_nome, k.nome);
            linha.setTextViewText(R.id.cartao_vencimento, Textos.diaMes(k.vencimento));
            linha.setTextViewText(R.id.cartao_valor, Textos.dinheiro(k.faturaAberta, oculto));
            v.addView(R.id.cartoes, linha);
        }

        v.removeAllViews(R.id.orcamentos);
        v.setViewVisibility(R.id.orcamentos_cabeca, n[1] > 0 ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.orcamentos_alerta, Textos.orcamentos(r.estourados, r.emAlerta));
        for (Resumo.Orcamento q : r.orcamentos.subList(0, n[1])) {
            RemoteViews linha = new RemoteViews(pacote, R.layout.widget_orcamento);
            linha.setTextViewText(R.id.orc_nome, q.categoria);
            linha.setTextViewText(R.id.orc_valor, Textos.gastoDe(q.gasto, q.limite, q.percentual, oculto));
            int qual = "exceeded".equals(q.status) ? R.id.orc_barra_estourado
                    : "warning".equals(q.status) ? R.id.orc_barra_alerta : R.id.orc_barra_ok;
            linha.setViewVisibility(qual, View.VISIBLE);
            linha.setProgressBar(qual, 100, (int) Math.max(0, Math.min(100, Math.round(q.percentual))), false);
            v.addView(R.id.orcamentos, linha);
        }

        v.removeAllViews(R.id.transacoes);
        v.setViewVisibility(R.id.transacoes_titulo, n[2] > 0 ? View.VISIBLE : View.GONE);
        for (Resumo.Transacao t : r.transacoes.subList(0, n[2])) {
            RemoteViews linha = new RemoteViews(pacote, R.layout.widget_transacao);
            linha.setTextViewText(R.id.tx_nome, t.descricao);
            linha.setTextViewText(R.id.tx_data, Textos.diaMes(t.data));
            int qual = t.entrada ? R.id.tx_entrada : R.id.tx_saida;
            linha.setViewVisibility(R.id.tx_saida, t.entrada ? View.GONE : View.VISIBLE);
            linha.setViewVisibility(R.id.tx_entrada, t.entrada ? View.VISIBLE : View.GONE);
            linha.setTextViewText(qual, (t.entrada && !oculto ? "+ " : "") + Textos.dinheiro(t.valor, oculto));
            v.addView(R.id.transacoes, linha);
        }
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
