#!/usr/bin/env bash
# Testa, compila, assina e confere o APK. Só usa pacotes do Ubuntu 24.04:
#   sudo apt-get install --no-install-recommends openjdk-21-jdk-headless aapt \
#     apksigner zipalign android-sdk-platform-23 dalvik-exchange libandroid-json-java
#
# Assinatura: o Android só atualiza um app se a chave for a mesma. A chave fica
# em POUP_WIDGET_CHAVE (padrão: ./chave.p12, fora do git) e é criada se faltar.
set -euo pipefail
cd "$(dirname "$0")"

ANDROID=/usr/lib/android-sdk/platforms/android-23/android.jar
JSON=/usr/share/java/com.android.json.jar
CHAVE=${POUP_WIDGET_CHAVE:-$PWD/chave.p12}
export SENHA=${POUP_WIDGET_SENHA:-poup-widget}
OUT=build
rm -rf "$OUT" && mkdir -p "$OUT"/{gen,classes,testes}

if [ ! -f "$CHAVE" ]; then
  echo "Criando a chave de assinatura em $CHAVE"
  (umask 077 && keytool -genkeypair -keystore "$CHAVE" -storetype PKCS12 -storepass:env SENHA \
    -alias poup -keyalg RSA -keysize 3072 -validity 10950 -dname "CN=Poup Widget")
fi

javac -nowarn -encoding UTF-8 -cp "$JSON" -d "$OUT/testes" \
  src/br/poup/widget/{Resumo,Textos}.java test/Testes.java
java -cp "$OUT/testes:$JSON" br.poup.widget.Testes

# O endereço do Poup. já preenchido no app, sem ir para o repositório.
cp -r res "$OUT/res"
if [ -n "${POUP_WIDGET_ENDERECO:-}" ]; then
  [[ "$POUP_WIDGET_ENDERECO" =~ ^https://[a-z0-9.-]+$ ]] || { echo "POUP_WIDGET_ENDERECO inválido"; exit 1; }
  sed -i "s|\(name=\"endereco_padrao\">\)<|\1$POUP_WIDGET_ENDERECO<|" "$OUT/res/values/textos.xml"
fi

aapt package -f -m -M AndroidManifest.xml -S "$OUT/res" -I "$ANDROID" -J "$OUT/gen"
javac -nowarn -Xlint:-options -encoding UTF-8 -source 8 -target 8 -bootclasspath "$ANDROID" -cp "$ANDROID" \
  -d "$OUT/classes" $(find src "$OUT/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output="$OUT/classes.dex" "$OUT/classes"

# -0 arsc: do Android 11 em diante, resources.arsc comprimido não instala.
aapt package -f -M AndroidManifest.xml -S "$OUT/res" -I "$ANDROID" -0 arsc -F "$OUT/cru.apk"
(cd "$OUT" && aapt add cru.apk classes.dex >/dev/null)
zipalign -f 4 "$OUT/cru.apk" "$OUT/alinhado.apk"
apksigner sign --ks "$CHAVE" --ks-type PKCS12 --ks-pass env:SENHA --out "$OUT/poup-widget.apk" "$OUT/alinhado.apk"
apksigner verify --min-sdk-version 26 "$OUT/poup-widget.apk"
echo "Pronto: $PWD/$OUT/poup-widget.apk"
