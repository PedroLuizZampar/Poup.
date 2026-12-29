package br.poup.widget;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * O que o widget guarda. O token e a última resposta ficam cifrados com uma
 * chave do Android Keystore, que não sai do aparelho.
 */
final class Cofre {
    private static final String CHAVE = "poup_widget";
    private final SharedPreferences prefs;

    Cofre(Context c) {
        prefs = c.getSharedPreferences("poup", Context.MODE_PRIVATE);
    }

    String origem() {
        return prefs.getString("origem", null);
    }

    String token() {
        return abrir("token");
    }

    boolean conectado() {
        return origem() != null && prefs.contains("token");
    }

    String resposta() {
        return abrir("resposta");
    }

    long quando() {
        return prefs.getLong("quando", 0);
    }

    String problema() {
        return prefs.getString("problema", null);
    }

    boolean oculto() {
        return prefs.getBoolean("oculto", false);
    }

    void conectar(String origem, String token, String resposta) throws GeneralSecurityException {
        String t = fechar(token);
        String r = fechar(resposta);
        prefs.edit()
                .putString("origem", origem)
                .putString("token", t)
                .putString("resposta", r)
                .putLong("quando", System.currentTimeMillis())
                .remove("problema")
                .commit();
    }

    void guardar(String resposta) throws GeneralSecurityException {
        prefs.edit()
                .putString("resposta", fechar(resposta))
                .putLong("quando", System.currentTimeMillis())
                .remove("problema")
                .commit();
    }

    /** O último número bom continua na tela; só a mensagem muda. */
    void falhou(String problema) {
        prefs.edit().putString("problema", problema).commit();
    }

    void alternarOculto() {
        prefs.edit().putBoolean("oculto", !oculto()).commit();
    }

    void limpar() {
        prefs.edit().clear().commit();
    }

    private static SecretKey chave() throws GeneralSecurityException {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            SecretKey k = (SecretKey) ks.getKey(CHAVE, null);
            if (k != null) return k;
        } catch (java.io.IOException e) {
            throw new GeneralSecurityException(e);
        }
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(CHAVE, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return g.generateKey();
    }

    private static synchronized String fechar(String texto) throws GeneralSecurityException {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, chave());
        byte[] dados = c.doFinal(texto.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        return Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(dados, Base64.NO_WRAP);
    }

    private String abrir(String nome) {
        String s = prefs.getString(nome, null);
        if (s == null) return null;
        try {
            String[] p = s.split(":");
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, chave(), new GCMParameterSpec(128, Base64.decode(p[0], Base64.NO_WRAP)));
            return new String(c.doFinal(Base64.decode(p[1], Base64.NO_WRAP)), java.nio.charset.StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | RuntimeException e) {
            return null; // chave perdida: a tela pede para conectar de novo
        }
    }
}
