#!/usr/bin/env bash
# Boots an Android emulator and drives Find in Chrome and in a WebView.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd); cd "$here/.."; out=$(cd .. && pwd)/agent-jobs-out
sdk=${ANDROID_HOME:-/usr/local/lib/android/sdk}; export ANDROID_HOME=$sdk PATH=$sdk/cmdline-tools/latest/bin:$sdk/platform-tools:$sdk/emulator:$PATH ANDROID_AVD_HOME=$HOME/avd; mkdir -p "$ANDROID_AVD_HOME"
ls -la /dev/kvm; sudo chmod 666 /dev/kvm; ls "$sdk/build-tools" "$sdk/platforms" | tail -6
npm ci --no-audit --no-fund --legacy-peer-deps 2>&1 | tail -1
rm -rf node_modules/find-layer/dist && cp -r ../packages/find-layer/dist node_modules/find-layer/dist && npx vite build > "$out/build.log" 2>&1
image=${1:-"system-images;android-36;google_apis_playstore;x86_64"}
if [ "$image" = latest ]; then image=$(sdkmanager --list 2>/dev/null | grep -oE 'system-images;android-[0-9.]+;google_apis_playstore[a-z0-9_]*;x86_64' | sort -t- -k3 -V | tail -1); fi; echo "$image"
yes | sdkmanager emulator "$image" > "$out/sdk.log" 2>&1; tail -2 "$out/sdk.log"
echo no | avdmanager create avd -f -n phone -k "$image" -d pixel_7 | tail -1
adb start-server; sleep 2; ls "$HOME/.android" | head
emulator -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 > "$out/emulator.log" 2>&1 &
timeout 600 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'; echo booted; sleep 15
bt=$(ls -d "$sdk"/build-tools/* | tail -1); plat=$(ls -d "$sdk"/platforms/android-* | sort -V | tail -1)/android.jar; w=$(mktemp -d)
javac -source 17 -target 17 -cp "$plat" -d "$w" "$here/Main.java" 2>&1 | grep -v warning; "$bt/d8" --lib "$plat" --min-api 26 --output "$w" $(find "$w" -name '*.class')
"$bt/aapt2" link -o "$w/a.apk" -I "$plat" --manifest "$here/AndroidManifest.xml"; (cd "$w" && zip -qj a.apk classes.dex); "$bt/zipalign" -f 4 "$w/a.apk" "$w/b.apk"
keytool -genkeypair -keystore "$w/k" -storepass testing -keypass testing -alias a -keyalg RSA -dname CN=test -validity 30 2>/dev/null; "$bt/apksigner" sign --ks "$w/k" --ks-pass pass:testing "$w/b.apk"; adb install "$w/b.apk"
v=$(curl -fsS https://archive.mozilla.org/pub/fenix/releases/ | grep -oE '[0-9]+\.[0-9.]+/' | tr -d / | sort -V | tail -1); echo "fenix $v"
curl -fsSL -o "$w/f.apk" "https://archive.mozilla.org/pub/fenix/releases/$v/android/fenix-$v-android-x86_64/fenix-$v.multi.android-x86_64.apk" && adb install "$w/f.apk"
timeout 1900 node "$here/find.mjs" "$out" ${2:-}
adb emu kill
