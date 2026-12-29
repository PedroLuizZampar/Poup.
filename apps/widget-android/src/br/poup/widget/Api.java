package br.poup.widget;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONException;

/** As três leituras do widget. */
final class Api {
    /** Mensagem curta, que cabe no cabeçalho do widget. */
    static final class Falha extends Exception {
        Falha(String mensagem) {
            super(mensagem);
        }
    }

    private static final int TETO = 512 * 1024;

    private Api() {}

    /** Devolve tudo que o widget desenha, num JSON só, já conferido. */
    static String buscar(String origem, String token) throws Falha {
        try {
            String tudo = Resumo.juntar(
                    ler(origem, token, "resumo"),
                    ler(origem, token, "orcamentos"),
                    ler(origem, token, "transacoes?limite=20"));
            Resumo.ler(tudo); // só se guarda o que dá para desenhar
            return tudo;
        } catch (JSONException e) {
            throw new Falha("Resposta inesperada");
        }
    }

    private static String ler(String origem, String token, String rota) throws Falha {
        HttpsURLConnection c = null;
        try {
            c = (HttpsURLConnection) new URL(origem + "/api/widgets/" + rota).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(45000); // a função na Vercel pode acordar devagar
            // Um redirecionamento levaria o token junto para outro endereço.
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.setRequestProperty("Accept", "application/json");

            int status = c.getResponseCode();
            if (status == 401) throw new Falha("Token inválido");
            if (status >= 300 && status < 400) throw new Falha("Endereço redireciona");
            if (status == 404) throw new Falha("Endereço errado");
            if (status == 429) throw new Falha("Muitas tentativas");
            if (status != 200) throw new Falha("Erro " + status);

            return texto(c.getInputStream());
        } catch (IOException e) {
            throw new Falha("Sem conexão");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String texto(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[8192];
        for (int n; (n = in.read(b)) > 0; ) {
            out.write(b, 0, n);
            if (out.size() > TETO) throw new IOException("resposta grande demais");
        }
        return out.toString("UTF-8");
    }
}
