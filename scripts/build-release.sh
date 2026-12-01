#!/usr/bin/env bash
# Compila o Goatai em modo RELEASE non-component (uso real, performance).
#
# Diferenças em relação ao build de desenvolvimento (out/Default):
#   - is_component_build=false (sem DSOs duplicados, sem overhead de PLT)
#   - disable_fieldtrial_testing_config=true (não aplica o JSON de field
#     trials de teste; builds não-branded aplicam por padrão e isso quebrava
#     render de páginas, clipboard e flags do V8)
#   - dcheck_always_on=false (DCHECKs não derrubam o processo)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$ROOT/depot_tools:$PATH"
export DEPOT_TOOLS_UPDATE=0
cd "$ROOT/src"

ARGS='is_debug=false is_component_build=false chrome_pgo_phase=0 symbol_level=1 blink_symbol_level=1 proprietary_codecs=true ffmpeg_branding="Chrome" treat_warnings_as_errors=false use_thin_lto=false disable_fieldtrial_testing_config=true dcheck_always_on=false'

# gn pode reportar erros dos targets de installer (o binário foi renomeado
# para goatai). O build.ninja é gerado mesmo assim; seguimos nesse caso.
if ! gn gen out/Release --args="$ARGS"; then
  if [ -f out/Release/build.ninja ]; then
    echo "aviso: gn reportou erros de installers; build.ninja gerado, seguindo."
  else
    echo "erro: gn gen falhou e não gerou out/Release/build.ninja" >&2
    exit 1
  fi
fi

autoninja -C out/Release "$@" chrome
ln -sfn goatai out/Release/chrome
"$ROOT/scripts/install-extensions.sh"
