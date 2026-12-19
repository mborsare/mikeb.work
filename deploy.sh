#!/bin/sh
# Deploy this checkout's Wordsmith to the existing Oldbook installation.
set -eu
case "${1-}" in
 '') dry_run=0 ;;
 --dry-run) dry_run=1 ;;
 *) echo 'Usage: ./deploy.sh [--dry-run]' >&2; exit 2 ;;
esac
wordsmith_root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
wordsmith_source=$wordsmith_root/backoffice/wordsmith
wordsmith_stage=$(mktemp -d "${TMPDIR:-/tmp}/wordsmith-deploy.XXXXXX")
trap 'rm -rf "$wordsmith_stage"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

cp "$wordsmith_root/wordsmith.html" "$wordsmith_root/wordsmith-sw.js" "$wordsmith_stage/"
for file in server.cjs engine.js palette.js enable1.txt manifest.webmanifest package.json package-lock.json ComicShanns-Bold.woff2 ComicShanns-LICENSE.md; do
 cp "$wordsmith_source/$file" "$wordsmith_stage/$file"
done
cp "$wordsmith_root/fonts/ComicMono-Regular.woff" "$wordsmith_stage/ComicMono-Regular.woff"
cp "$wordsmith_source/vendor/qrcode.cjs" "$wordsmith_source/vendor/qrcode.LICENSE.txt" "$wordsmith_stage/"
cp -R "$wordsmith_source/definitions" "$wordsmith_source/icons" "$wordsmith_stage/"
cp "$wordsmith_source/update-phone-oldbook.sh" "$wordsmith_stage/install.sh"
sh -n "$wordsmith_stage/install.sh"

if [ "$dry_run" = 1 ]; then
 echo 'Wordsmith package ready. Dry run: nothing uploaded or installed.'
 exit 0
fi

echo 'Uploading Wordsmith to Oldbook...'
wordsmith_remote=$(ssh oldbook 'mktemp -d /home/mikeb/Projects/wordsmith-update.XXXXXX')
case "$wordsmith_remote" in
 /home/mikeb/Projects/wordsmith-update.*) ;;
 *) echo 'Oldbook did not return a staging directory.' >&2; exit 1 ;;
esac
case "$wordsmith_remote" in
 *[!a-zA-Z0-9_./-]*) echo 'Invalid staging directory.' >&2; exit 1 ;;
esac
scp -r "$wordsmith_stage/." "oldbook:$wordsmith_remote/"
ssh -t oldbook "sudo sh '$wordsmith_remote/install.sh' '$wordsmith_remote' && rm -rf '$wordsmith_remote'"
