package br.poup.widget;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** As respostas de `/resumo`, `/orcamentos` e `/transacoes`, já lidas. Sem Android aqui: é testável na JVM. */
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

    static final class Orcamento {
        String categoria;
        double limite;
        double gasto;
        double percentual;
        String status; // ok, warning, exceeded
    }

    static final class Transacao {
        String data;
        String descricao;
        double valor;
        boolean entrada;
    }

    String atualizadoEm;
    double saldoTotal;
    double entradas;
    double saidas;
    double saldoDoMes;
    Fatura proxima; // null: nada a pagar
    final List<Cartao> cartoes = new ArrayList<>();
    final List<Orcamento> orcamentos = new ArrayList<>(); // do mais gasto para o menos
    final List<Transacao> transacoes = new ArrayList<>();
    int estourados;
    int emAlerta;

    /** Junta as três respostas num texto só, que é o que se guarda. */
    static String juntar(String resumo, String orcamentos, String transacoes) throws JSONException {
        return new JSONObject()
                .put("resumo", new JSONObject(resumo))
                .put("orcamentos", new JSONObject(orcamentos))
                .put("transacoes", new JSONObject(transacoes))
                .toString();
    }

    static Resumo ler(String json) throws JSONException {
        JSONObject tudo = new JSONObject(json);
        JSONObject o = tudo.getJSONObject("resumo");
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

        JSONArray lista = tudo.getJSONObject("orcamentos").getJSONArray("orcamentos");
        for (int i = 0; i < lista.length(); i++) {
            JSONObject b = lista.getJSONObject(i);
            Orcamento q = new Orcamento();
            q.categoria = b.getString("categoria");
            q.limite = b.getDouble("limite");
            q.gasto = b.getDouble("gasto");
            q.percentual = b.getDouble("percentual");
            q.status = b.getString("status");
            r.orcamentos.add(q);
        }
        Collections.sort(r.orcamentos, new Comparator<Orcamento>() {
            @Override
            public int compare(Orcamento a, Orcamento b) {
                return Double.compare(b.percentual, a.percentual);
            }
        });

        lista = tudo.getJSONObject("transacoes").getJSONArray("transacoes");
        for (int i = 0; i < lista.length(); i++) {
            JSONObject b = lista.getJSONObject(i);
            Transacao t = new Transacao();
            t.data = b.getString("data");
            t.descricao = b.isNull("descricao") ? "Sem descrição" : b.getString("descricao");
            t.valor = b.getDouble("valor");
            t.entrada = "receita".equals(b.getString("tipo"));
            r.transacoes.add(t);
        }
        return r;
    }
}
