#!/usr/bin/env bash
# Packs a build made with `npm run build:app` for the website, which serves it at /app/:
#   app/      the build
#   deploy/   root-sw.js and root-boot.js for the root of the site, and app-headers
# Writes nexmap-web-app.tar.gz and SHA256SUMS to release/. The same files always give the
# same archive, so its checksum can be checked by building it again.
set -euo pipefail
cd "$(dirname "$0")/.."

grep -q 'src="/app/assets/' dist/index.html || {
  echo 'dist/ is not a build for /app/. Run: npm run build:app' >&2
  exit 1
}
rm -rf release
mkdir -p release/tree
cp -r dist release/tree/app
mkdir release/tree/deploy
cp deploy/root-sw.js deploy/root-boot.js deploy/app-headers release/tree/deploy/
chmod -R u=rwX,go=rX release/tree
tar --sort=name --mtime='2000-01-01 00:00Z' --owner=0 --group=0 --numeric-owner --format=ustar \
  -C release/tree -cf - app deploy | gzip -9n > release/nexmap-web-app.tar.gz
rm -r release/tree
(cd release && sha256sum nexmap-web-app.tar.gz > SHA256SUMS && cat SHA256SUMS)
