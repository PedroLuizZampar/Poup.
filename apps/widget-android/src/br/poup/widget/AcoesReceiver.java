package br.poup.widget;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Os dois botões do widget. */
public class AcoesReceiver extends BroadcastReceiver {
    static final String ATUALIZAR = "br.poup.widget.ATUALIZAR";
    static final String OCULTAR = "br.poup.widget.OCULTAR";

    static PendingIntent intencao(Context c, String acao) {
        Intent i = new Intent(c, AcoesReceiver.class).setAction(acao);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (OCULTAR.equals(i.getAction())) {
            new Cofre(c).alternarOculto();
            PoupWidget.desenharTodos(c, false);
        } else if (ATUALIZAR.equals(i.getAction())) {
            boolean online = AtualizacaoJob.online(c);
            if (!online) new Cofre(c).falhou("Sem internet");
            PoupWidget.desenharTodos(c, online);
            AtualizacaoJob.agendar(c); // sem internet, o job espera a rede voltar
        }
    }
}
