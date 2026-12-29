package br.poup.widget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import java.security.GeneralSecurityException;

/** Conectar e desconectar. Abre ao pôr o widget na tela e pelo ícone do app. */
public class ConfigActivity extends Activity {
    private int widgetId;
    private EditText endereco;
    private EditText token;
    private TextView aviso;
    private Button conectar;
    private Button desconectar;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        // Sair sem conectar cancela o widget que estava sendo posto.
        setResult(RESULT_CANCELED, resultado());

        Cofre cofre = new Cofre(this);
        if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID && cofre.conectado() && cofre.token() != null) {
            concluir(); // já conectado: o segundo widget não pergunta de novo
            return;
        }

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE); // token fora de captura de tela
        setContentView(R.layout.config);
        endereco = (EditText) findViewById(R.id.campo_endereco);
        token = (EditText) findViewById(R.id.campo_token);
        aviso = (TextView) findViewById(R.id.aviso);
        conectar = (Button) findViewById(R.id.conectar);
        desconectar = (Button) findViewById(R.id.desconectar);
        if (estado == null) endereco.setText(cofre.origem() != null ? cofre.origem() : getString(R.string.endereco_padrao));
        desconectar.setVisibility(cofre.conectado() ? View.VISIBLE : View.GONE);

        conectar.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                tentar();
            }
        });
        desconectar.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                new Cofre(ConfigActivity.this).limpar();
                PoupWidget.desenharTodos(ConfigActivity.this, false);
                endereco.setText(R.string.endereco_padrao);
                token.setText("");
                desconectar.setVisibility(View.GONE);
                avisar("Desconectado. Para cortar o acesso de vez, revogue o token no Perfil do Poup.");
            }
        });
    }

    private void tentar() {
        final String origem = Textos.origem(endereco.getText().toString());
        final String t = token.getText().toString().trim();
        if (endereco.getText().toString().trim().startsWith("poup_")) {
            endereco.setText("");
            avisar("Isso é o token, e ele vai no segundo campo. Aqui vai o endereço do site do Poup.");
            return;
        }
        if (origem == null) {
            avisar("No primeiro campo vai o endereço do site do Poup., como https://poup.exemplo.com");
            return;
        }
        if (!t.matches("poup_[A-Za-z0-9_-]+")) {
            avisar("O token começa com poup_. Copie de novo no Perfil.");
            return;
        }
        conectar.setEnabled(false);
        conectar.setText("Conectando…");
        aviso.setVisibility(View.GONE);
        new Thread(new Runnable() {
            @Override
            public void run() {
                String erro = null;
                try {
                    String resposta = Api.buscar(origem, t);
                    new Cofre(ConfigActivity.this).conectar(origem, t, resposta);
                } catch (Api.Falha e) {
                    erro = e.getMessage() + ". Confira o endereço e o token.";
                } catch (GeneralSecurityException e) {
                    erro = "Não consegui guardar o token com segurança neste aparelho.";
                }
                final String fim = erro;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (isDestroyed()) return;
                        if (fim == null) {
                            concluir();
                            return;
                        }
                        conectar.setEnabled(true);
                        conectar.setText(R.string.conectar);
                        avisar(fim);
                    }
                });
            }
        }).start();
    }

    private void avisar(String texto) {
        aviso.setText(texto);
        aviso.setVisibility(View.VISIBLE);
    }

    private Intent resultado() {
        return new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
    }

    private void concluir() {
        PoupWidget.desenharTodos(this, false);
        AtualizacaoJob.agendar(this);
        setResult(RESULT_OK, resultado());
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID && conectar != null) {
            android.widget.Toast.makeText(this, "Conectado. Agora ponha o widget na tela inicial.", android.widget.Toast.LENGTH_LONG).show();
        }
        finish();
    }
}
