package br.poup.widget;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;

/**
 * O que enche o cofrinho. Sai em branco: a cor vem do `tint` do layout, que
 * segue o tema mesmo quando o widget não redesenha.
 */
final class Cofrinho {
    /** Largura sobre altura de cofre_contorno.png. */
    static final float PROPORCAO = 840f / 637f;

    private Cofrinho() {}

    static Bitmap nivel(Context c, float nivel) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inScaled = false;
        Bitmap dentro = BitmapFactory.decodeResource(c.getResources(), R.drawable.cofre_dentro, o);
        int w = dentro.getWidth();
        int h = dentro.getHeight();
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        if (nivel <= 0) return b;

        Canvas tela = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.WHITE);
        // Pouco dinheiro ainda aparece: abaixo de 6% só haveria uma mancha nos pés.
        float y = h * (1 - Math.max(0.06f, nivel));
        // Cheio não tem onda, senão pareceria faltar.
        float onda = nivel >= 0.97f ? 0 : h * 0.026f;
        p.setAlpha(140);
        tela.drawPath(agua(w, h, y - onda * 0.6f, onda, w * 0.40f, 0), p);
        p.setAlpha(255);
        tela.drawPath(agua(w, h, y + onda * 0.6f, onda, w * 0.46f, w * 0.17f), p);
        p.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
        tela.drawBitmap(dentro, 0, 0, p);
        return b;
    }

    private static Path agua(int w, int h, float y, float altura, float periodo, float fase) {
        Path a = new Path();
        a.moveTo(-fase, y);
        float sinal = -1;
        for (float x = -fase; x < w; x += periodo / 2) {
            a.rQuadTo(periodo / 4, altura * sinal, periodo / 2, 0);
            sinal = -sinal;
        }
        a.lineTo(w * 2, h);
        a.lineTo(-fase, h);
        a.close();
        return a;
    }
}
