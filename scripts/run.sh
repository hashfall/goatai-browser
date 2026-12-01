#!/usr/bin/env bash
# Executa o binário compilado com um perfil separado do Chrome do sistema.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Prefere o build release (non-component); cai para o de dev se não existir.
BIN="$ROOT/src/out/Release/goatai"
[ -x "$BIN" ] || BIN="$ROOT/src/out/Default/goatai"
# Não herdar app id de outros apps Electron/Chrome.
unset CHROME_DESKTOP
"$ROOT/scripts/install-extensions.sh"
PROFILE="${GOATAI_USER_DATA_DIR:-$ROOT/.run/profile}"
mkdir -p "$PROFILE"
exec "$BIN" --load-extension="$ROOT/extensions/goatai_ai,$ROOT/extensions/goatai_android" \
  --user-data-dir="$PROFILE" --no-first-run --no-default-browser-check \
  --disable-field-trial-config --silent-debugger-extension-api "$@"
