package br.poup.widget;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** As respostas de `/resumo`, `/cartoes` e `/orcamentos`, já lidas. Sem Android aqui: é testável na JVM. */
final class Resumo {
    static final class Fatura {
        String cartao;
        double restante;
        String vencimento;
    }

    /** Um cartão com a fatura que interessa agora: a fechada a pagar ou, sem ela, a aberta. */
    static final class Cartao {
        String nome;
        boolean fechada;
        double valor;
        String vencimento; // null se o cartão não tem fechamento configurado
        boolean temLimite;
        double limiteLivre;
        double limiteUsado; // percentual
    }

    static final class Orcamento {
        String categoria;
        double limite;
        double gasto;
        double percentual;
        String status; // ok, warning, exceeded
    }

    String atualizadoEm;
    double saldoTotal;
    double entradas;
    double saidas;
    double saldoDoMes;
    Fatura proxima; // null: nada a pagar
    final List<Cartao> cartoes = new ArrayList<>(); // o que vence primeiro na frente
    final List<Orcamento> orcamentos = new ArrayList<>(); // do mais gasto para o menos
    int estourados;
    int emAlerta;

    /** Junta as três respostas num texto só, que é o que se guarda. */
    static String juntar(String resumo, String cartoes, String orcamentos) throws JSONException {
        return new JSONObject()
                .put("resumo", new JSONObject(resumo))
                .put("cartoes", new JSONObject(cartoes))
                .put("orcamentos", new JSONObject(orcamentos))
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
        JSONArray itens = tudo.getJSONObject("cartoes").getJSONArray("cartoes");
        for (int i = 0; i < itens.length(); i++) {
            JSONObject c = itens.getJSONObject(i);
            JSONObject aberta = c.getJSONObject("faturaAberta");
            JSONObject fechada = c.optJSONObject("faturaFechada");
            Cartao k = new Cartao();
            k.nome = c.getString("nome");
            k.fechada = fechada != null && fechada.getDouble("restante") > 0;
            k.valor = k.fechada ? fechada.getDouble("restante") : aberta.getDouble("valor");
            JSONObject f = k.fechada ? fechada : aberta;
            k.vencimento = f.isNull("vencimento") ? null : f.getString("vencimento");
            JSONObject limite = c.optJSONObject("limite");
            k.temLimite = limite != null;
            if (k.temLimite) {
                k.limiteLivre = limite.getDouble("disponivel");
                k.limiteUsado = limite.getDouble("percentualUsado");
            }
            r.cartoes.add(k);
        }
        Collections.sort(r.cartoes, new Comparator<Cartao>() {
            @Override
            public int compare(Cartao a, Cartao b) {
                if (a.vencimento == null || b.vencimento == null)
                    return (a.vencimento == null ? 1 : 0) - (b.vencimento == null ? 1 : 0);
                return a.vencimento.compareTo(b.vencimento);
            }
        });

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
        return r;
    }
}
