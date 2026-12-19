#!/bin/sh
set -eu
[ "$(id -u)" = 0 ] || { echo 'Run with sudo on Oldbook.' >&2; exit 1; }
app=/home/mikeb/Projects/wordsmith
update=${1:-/home/mikeb/Projects/wordsmith-phone-update}
backup=/var/backups/wordsmith/phone-$(date +%Y%m%d-%H%M%S)-$$
for file in palette.js enable1.txt package.json package-lock.json ComicMono-Regular.woff; do
 [ -s "$update/$file" ] || { echo "Missing release file: $file" >&2; exit 1; }
done
[ -s "$update/ComicShanns-Bold.woff2" ]
[ -s "$update/ComicShanns-LICENSE.md" ]
[ -s "$update/definitions/LICENSE.txt" ]
[ -s "$update/icons/favicon.svg" ]
[ -s "$update/icons/favicon.ico" ]
[ -s "$update/icons/apple-touch-icon.png" ]
[ -s "$update/icons/icon-maskable-512.png" ]
for letter in a b c d e f g h i j k l m n o p q r s t u v w x y z; do
 [ -s "$update/definitions/$letter.json" ]
done
/usr/bin/node --check "$update/server.cjs"
/usr/bin/node --check "$update/wordsmith-sw.js"
/usr/bin/node --check "$update/engine.js"
/usr/bin/node --check "$update/qrcode.cjs"
/usr/bin/node --check "$update/palette.js"
# Prepare changed dependencies before stopping or changing the live app.
replace_deps=0
if ! cmp -s "$update/package.json" "$app/backoffice/wordsmith/package.json" || ! cmp -s "$update/package-lock.json" "$app/backoffice/wordsmith/package-lock.json" || [ ! -d "$app/backoffice/wordsmith/node_modules/web-push" ]; then
 runuser -u mikeb -- npm ci --prefix "$update" --omit=dev --ignore-scripts --no-audit --no-fund
 replace_deps=1
fi
install -d -m 700 "$backup"
cp -p "$app/wordsmith.html" "$backup/wordsmith.html"
cp -p "$app/wordsmith-sw.js" "$backup/wordsmith-sw.js"
cp -p "$app/backoffice/wordsmith/manifest.webmanifest" "$backup/manifest.webmanifest"
cp -p "$app/backoffice/wordsmith/server.cjs" "$backup/server.cjs"
cp -p "$app/backoffice/wordsmith/engine.js" "$backup/engine.js"
for file in palette.js enable1.txt package.json package-lock.json ComicMono-Regular.woff ComicShanns-Bold.woff2 ComicShanns-LICENSE.md; do
 if [ -f "$app/backoffice/wordsmith/$file" ]; then cp -p "$app/backoffice/wordsmith/$file" "$backup/$file"; fi
done
if [ -f "$app/fonts/ComicMono-Regular.woff" ]; then cp -p "$app/fonts/ComicMono-Regular.woff" "$backup/site-ComicMono-Regular.woff"; fi
if [ "$replace_deps" = 1 ] && [ -d "$app/backoffice/wordsmith/node_modules" ]; then cp -Rp "$app/backoffice/wordsmith/node_modules" "$backup/node_modules"; fi
if [ -d "$app/backoffice/wordsmith/definitions" ]; then cp -R "$app/backoffice/wordsmith/definitions" "$backup/definitions"; fi
if [ -d "$app/backoffice/wordsmith/icons" ]; then cp -R "$app/backoffice/wordsmith/icons" "$backup/icons"; fi
for image in icon-192.png icon-512.png; do
 if [ -f "$app/backoffice/wordsmith/$image" ]; then cp -p "$app/backoffice/wordsmith/$image" "$backup/$image"; fi
done
if [ -f "$app/backoffice/wordsmith/vendor/qrcode.cjs" ]; then cp -p "$app/backoffice/wordsmith/vendor/qrcode.cjs" "$backup/qrcode.cjs"; fi
changed=0
rollback(){
 result=$?
 if [ "$result" != 0 ] && [ "$changed" = 1 ]; then
  set +e
  cp -p "$backup/wordsmith.html" "$app/wordsmith.html"
  cp -p "$backup/wordsmith-sw.js" "$app/wordsmith-sw.js"
  cp -p "$backup/manifest.webmanifest" "$app/backoffice/wordsmith/manifest.webmanifest"
  cp -p "$backup/server.cjs" "$app/backoffice/wordsmith/server.cjs"
  cp -p "$backup/engine.js" "$app/backoffice/wordsmith/engine.js"
  for file in palette.js enable1.txt package.json package-lock.json ComicMono-Regular.woff ComicShanns-Bold.woff2 ComicShanns-LICENSE.md; do
   if [ -f "$backup/$file" ]; then cp -p "$backup/$file" "$app/backoffice/wordsmith/$file"; fi
  done
  if [ -f "$backup/site-ComicMono-Regular.woff" ]; then cp -p "$backup/site-ComicMono-Regular.woff" "$app/fonts/ComicMono-Regular.woff"; fi
  if [ "$replace_deps" = 1 ]; then
   rm -rf "$app/backoffice/wordsmith/node_modules"
   if [ -d "$backup/node_modules" ]; then cp -Rp "$backup/node_modules" "$app/backoffice/wordsmith/node_modules"; fi
  fi
  if [ -d "$backup/definitions" ]; then cp -Rp "$backup/definitions/." "$app/backoffice/wordsmith/definitions/"; fi
  if [ -d "$backup/icons" ]; then cp -Rp "$backup/icons/." "$app/backoffice/wordsmith/icons/"; fi
  for image in icon-192.png icon-512.png; do
   if [ -f "$backup/$image" ]; then cp -p "$backup/$image" "$app/backoffice/wordsmith/$image"; fi
  done
  if [ -f "$backup/qrcode.cjs" ]; then cp -p "$backup/qrcode.cjs" "$app/backoffice/wordsmith/vendor/qrcode.cjs"; fi
  systemctl restart wordsmith.service
  echo "Update failed; restored code from $backup" >&2
 fi
 exit "$result"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
changed=1
systemctl stop wordsmith.service
install -d -o mikeb -g mikeb -m 755 "$app/backoffice/wordsmith/vendor"
install -o mikeb -g mikeb -m 644 "$update/qrcode.cjs" "$app/backoffice/wordsmith/vendor/qrcode.cjs"
install -o mikeb -g mikeb -m 644 "$update/qrcode.LICENSE.txt" "$app/backoffice/wordsmith/vendor/qrcode.LICENSE.txt"
install -o mikeb -g mikeb -m 644 "$update/wordsmith.html" "$app/wordsmith.html"
install -o mikeb -g mikeb -m 644 "$update/wordsmith-sw.js" "$app/wordsmith-sw.js"
install -o mikeb -g mikeb -m 644 "$update/manifest.webmanifest" "$app/backoffice/wordsmith/manifest.webmanifest"
install -o mikeb -g mikeb -m 644 "$update/server.cjs" "$app/backoffice/wordsmith/server.cjs"
install -o mikeb -g mikeb -m 644 "$update/engine.js" "$app/backoffice/wordsmith/engine.js"
for file in palette.js enable1.txt package.json package-lock.json ComicMono-Regular.woff; do
 install -o mikeb -g mikeb -m 644 "$update/$file" "$app/backoffice/wordsmith/$file"
done
install -d -o mikeb -g mikeb -m 755 "$app/fonts"
install -o mikeb -g mikeb -m 644 "$update/ComicMono-Regular.woff" "$app/fonts/ComicMono-Regular.woff"
if [ "$replace_deps" = 1 ]; then
 rm -rf "$app/backoffice/wordsmith/node_modules"
 mv "$update/node_modules" "$app/backoffice/wordsmith/node_modules"
fi
install -o mikeb -g mikeb -m 644 "$update/ComicShanns-Bold.woff2" "$app/backoffice/wordsmith/ComicShanns-Bold.woff2"
install -o mikeb -g mikeb -m 644 "$update/ComicShanns-LICENSE.md" "$app/backoffice/wordsmith/ComicShanns-LICENSE.md"
install -d -o mikeb -g mikeb -m 755 "$app/backoffice/wordsmith/definitions"
install -o mikeb -g mikeb -m 644 "$update"/definitions/*.json "$app/backoffice/wordsmith/definitions/"
install -o mikeb -g mikeb -m 644 "$update/definitions/LICENSE.txt" "$app/backoffice/wordsmith/definitions/LICENSE.txt"
install -d -o mikeb -g mikeb -m 755 "$app/backoffice/wordsmith/icons"
install -o mikeb -g mikeb -m 644 "$update"/icons/* "$app/backoffice/wordsmith/icons/"
install -o mikeb -g mikeb -m 644 "$update/icons/icon-192.png" "$app/backoffice/wordsmith/icon-192.png"
install -o mikeb -g mikeb -m 644 "$update/icons/icon-512.png" "$app/backoffice/wordsmith/icon-512.png"
systemctl restart wordsmith.service
sleep 1
systemctl is-active --quiet wordsmith.service
curl --fail --silent http://127.0.0.1:9091/wordsmith.html -o /dev/null
curl --fail --silent http://127.0.0.1:9091/backoffice/wordsmith/definitions/c.json -o /dev/null
curl --fail --silent http://127.0.0.1:9091/backoffice/wordsmith/icons/favicon.svg -o /dev/null
printf '\nWordsmith deployed: https://oldbook.work/wordsmith.html\nReload Wordsmith on both devices.\nGame data and passkey sessions are preserved.\n'
