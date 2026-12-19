#!/bin/sh
# First installation only. Run the staged copy as root on Oldbook.
set -eu
if [ "$(id -u)" != 0 ]; then echo 'Run with sudo on Oldbook.' >&2; exit 1; fi
release=/home/mikeb/Projects/wordsmith
passkey=/home/mikeb/Projects/passkey
cd "$release"
if [ -e /etc/systemd/system/wordsmith.service ]; then echo 'Wordsmith is already installed; refusing to overwrite it.' >&2; exit 1; fi
[ "$(sha256sum "$passkey/main.go" | cut -d ' ' -f 1)" = "$(cat deploy/passkey-source.sha256)" ] || { echo 'Passkey source changed since review; stopping.' >&2; exit 1; }
[ "$(sha256sum /etc/caddy/Caddyfile | cut -d ' ' -f 1)" = "$(cat deploy/caddy-source.sha256)" ] || { echo 'Caddy configuration changed since review; stopping.' >&2; exit 1; }
caddy validate --config "$release/deploy/Caddyfile" --adapter caddyfile
/usr/bin/node --check backoffice/wordsmith/server.cjs
backup=/var/backups/wordsmith/$(date +%Y%m%d-%H%M%S)
install -d -m 700 "$backup"
cp -p "$passkey/main.go" "$backup/passkey-main.go"
cp -p "$passkey/passkey" "$backup/passkey"
cp -p /etc/caddy/Caddyfile "$backup/Caddyfile"
changed=0
rollback() {
 result=$?
 if [ "$result" != 0 ] && [ "$changed" = 1 ]; then
  set +e
  echo "Install failed. Restoring passkey and Caddy from $backup" >&2
  systemctl disable --now wordsmith.service || true
  cp -p "$backup/passkey-main.go" "$passkey/main.go"
  install -o mikeb -g mikeb -m 755 "$backup/passkey" "$passkey/passkey.wordsmith-rollback"
  mv "$passkey/passkey.wordsmith-rollback" "$passkey/passkey"
  cp -p "$backup/Caddyfile" /etc/caddy/Caddyfile
  rm -f /etc/systemd/system/wordsmith.service
  systemctl daemon-reload
  systemctl restart passkey.service || true
  systemctl reload caddy.service || true
 fi
 exit "$result"
}
trap rollback EXIT
install -d -o mikeb -g mikeb -m 700 /home/mikeb/.local/share/wordsmith
changed=1
install -o mikeb -g mikeb -m 644 deploy/passkey-main.go "$passkey/main.go"
# Install via a new inode so an executing binary is never overwritten in place.
install -o mikeb -g mikeb -m 755 deploy/passkey "$passkey/passkey.wordsmith-next"
mv "$passkey/passkey.wordsmith-next" "$passkey/passkey"
install -o root -g root -m 644 deploy/Caddyfile /etc/caddy/Caddyfile
install -o root -g root -m 644 backoffice/wordsmith/wordsmith.service /etc/systemd/system/wordsmith.service
systemctl daemon-reload
systemctl restart passkey.service
systemctl enable --now wordsmith.service
systemctl reload caddy.service
sleep 1
systemctl is-active --quiet passkey.service wordsmith.service caddy.service
curl --fail --silent http://127.0.0.1:9091/wordsmith.html -o /dev/null
printf '\nWordsmith is ready: https://oldbook.work/wordsmith.html\n'
printf 'Existing passkeys are preserved. Sign in again to identify your player.\n'
printf 'Backups: %s\n' "$backup"
