package br.poup.widget;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Build;
import java.security.GeneralSecurityException;

/** Busca o resumo e redesenha. Job, e não receiver: a API pode levar mais que os 10 s de um broadcast. */
public class AtualizacaoJob extends JobService {
    private static final int ID = 1;

    static void agendar(Context c) {
        if (!new Cofre(c).conectado() || PoupWidget.ids(c).length == 0) return;
        JobInfo.Builder b = new JobInfo.Builder(ID, new ComponentName(c, AtualizacaoJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
        if (Build.VERSION.SDK_INT >= 31) {
            // API pública do Android 12; por reflexão porque o SDK deste build é o 23.
            try {
                JobInfo.Builder.class.getMethod("setExpedited", boolean.class).invoke(b, true);
            } catch (ReflectiveOperationException e) {
                // segue como job comum
            }
        }
        ((JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE)).schedule(b.build());
    }

    @SuppressWarnings("deprecation")
    static boolean online(Context c) {
        NetworkInfo n = ((ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE)).getActiveNetworkInfo();
        return n != null && n.isConnected();
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        final Context c = getApplicationContext();
        new Thread(new Runnable() {
            @Override
            public void run() {
                buscar(c);
                PoupWidget.desenharTodos(c, false);
                jobFinished(params, false); // o próximo ciclo de 30 min tenta de novo
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    private static void buscar(Context c) {
        Cofre cofre = new Cofre(c);
        String origem = cofre.origem();
        String token = cofre.token();
        if (origem == null || token == null) return;
        try {
            String resposta = Api.buscar(origem, token);
            // Desconectou ou trocou de token durante a busca: o resultado não vale mais.
            if (!token.equals(cofre.token())) return;
            cofre.guardar(resposta);
        } catch (Api.Falha e) {
            if (cofre.conectado()) cofre.falhou(e.getMessage());
        } catch (GeneralSecurityException e) {
            if (cofre.conectado()) cofre.falhou("Erro ao guardar");
        }
    }
}
