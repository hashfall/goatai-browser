@echo off
rem Executa o Goatai compilado em src\out\Release (perfil em .run\profile).
rem As extensoes (IA e Android) sao carregadas do proprio repo para manter o ID.
set "ROOT=%~dp0.."
"%ROOT%\src\out\Release\chrome.exe" ^
  --user-data-dir="%ROOT%\.run\profile" ^
  --load-extension="%ROOT%\extensions\goatai_ai,%ROOT%\extensions\goatai_android,%ROOT%\extensions\ublock_origin_lite" ^
  --disable-field-trial-config --silent-debugger-extension-api ^
  --no-first-run --no-default-browser-check %*
