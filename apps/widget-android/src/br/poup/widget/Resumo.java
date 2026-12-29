package br.poup.widget;

import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** O corpo de `GET /api/widgets/resumo`, já lido. Sem Android aqui: é testável na JVM. */
final class Resumo {
    static final class Fatura {
        String cartao;
        double restante;
        String vencimento;
    }

    static final class Cartao {
        String nome;
        double faturaAberta;
        String vencimento; // null se o cartão não tem fechamento configurado
    }

    String atualizadoEm;
    double saldoTotal;
    double entradas;
    double saidas;
    double saldoDoMes;
    Fatura proxima; // null: nada a pagar
    final List<Cartao> cartoes = new ArrayList<>();
    int estourados;
    int emAlerta;

    static Resumo ler(String json) throws JSONException {
        JSONObject o = new JSONObject(json);
        Resumo r = new Resumo();
        r.atualizadoEm = o.getString("atualizadoEm");
        r.saldoTotal = o.getDouble("saldoTotal");

        JSONObject mes = o.getJSONObject("mes");
        r.entradas = mes.getDouble("entradas");
        r.saidas = mes.getDouble("saidas");
        r.saldoDoMes = mes.getDouble("saldo");

        JSONObject cartoes = o.getJSONObject("cartoes");
        JSONObject p = cartoes.optJSONObject("proximoVencimento");
        if (p != null) {
            r.proxima = new Fatura();
            r.proxima.cartao = p.getString("cartao");
            r.proxima.restante = p.getDouble("restante");
            r.proxima.vencimento = p.getString("vencimento");
        }
        JSONArray itens = cartoes.getJSONArray("itens");
        for (int i = 0; i < itens.length(); i++) {
            JSONObject c = itens.getJSONObject(i);
            Cartao k = new Cartao();
            k.nome = c.getString("nome");
            k.faturaAberta = c.getDouble("faturaAberta");
            k.vencimento = c.isNull("vencimento") ? null : c.getString("vencimento");
            r.cartoes.add(k);
        }

        JSONObject orc = o.getJSONObject("orcamentos");
        r.estourados = orc.getInt("estourados");
        r.emAlerta = orc.getInt("emAlerta");
        return r;
    }
}
