#!/bin/sh
# Run the production build the way the Docker image does: Next's standalone server with its static
# files, public/ and the generated SQL (db/generated, db/legacy-drizzle) next to it (`next start` refuses output: standalone).
# The standalone server changes into its own folder, so relative paths in DATABASE_URL (pglite:)
# and UPLOAD_DIR are made absolute here first.
set -e
cd "$(dirname "$0")/.."
root=$(pwd)
out=.next/standalone
[ -f "$out/server.js" ] || { echo "No build found: run npm run build first" >&2; exit 1; }
rm -rf "$out/.next/static" "$out/public" "$out/db"
cp -r .next/static "$out/.next/static"
cp -r public "$out/public"
mkdir -p "$out/db"
cp -r db/generated db/legacy-drizzle "$out/db/"
case "${DATABASE_URL:-}" in
  pglite:/*|pglite:memory*) ;;
  pglite:*) DATABASE_URL="pglite:$root/${DATABASE_URL#pglite:}"; export DATABASE_URL ;;
esac
case "${UPLOAD_DIR:-}" in
  ""|/*) ;;
  *) UPLOAD_DIR="$root/$UPLOAD_DIR"; export UPLOAD_DIR ;;
esac
# our SIGTERM handler (src/instrumentation.ts) closes the database and exits 0, not Next's 143
export NEXT_MANUAL_SIG_HANDLE=true
exec node "$out/server.js"
