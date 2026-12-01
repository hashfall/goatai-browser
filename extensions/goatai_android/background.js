// Service worker do Goatai Android: atende a Goatai IA (outra extensão) e
// repassa os comandos android_* para a ponte local.
importScripts('bridge_client.js');

const bridge = new GoataiBridge('agent');

// Só a extensão Goatai IA pode controlar o Android.
const TRUSTED_NAMES = new Set(['Goatai IA']);

async function trusted(sender) {
  if (!sender || !sender.id) return false;
  try {
    const info = await chrome.management.get(sender.id);
    return info.enabled && TRUSTED_NAMES.has(info.name);
  } catch (e) {
    return false;
  }
}

async function handle(msg) {
  if (!msg || msg.type !== 'goatai-android') throw new Error('mensagem inválida');
  const cmd = String(msg.cmd || '');
  const args = msg.args || {};
  if (cmd === 'status') return bridge.call('status');
  if (cmd === 'start_emulator') return bridge.call('start_emulator', args, 30000);
  return bridge.call('agent', {cmd, args}, cmd === 'install_apk' ? 320000 : 90000);
}

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (!(await trusted(sender))) {
      sendResponse({ok: false, error: 'extensão não autorizada'});
      return;
    }
    try {
      sendResponse({ok: true, result: await handle(msg)});
    } catch (e) {
      sendResponse({ok: false, error: e instanceof Error ? e.message : String(e)});
    }
  })();
  return true;
});
