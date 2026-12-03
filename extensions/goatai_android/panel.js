// Painel Goatai Android: tela do Android via scrcpy (H.264 → WebCodecs) e
// entrada (toque, rolagem, teclado) pelo protocolo de controle do scrcpy.

const $ = (id) => document.getElementById(id);
const canvas = $('screen');
const ctx = canvas.getContext('2d', {alpha: false, desynchronized: true});
const overlay = $('overlay');
const overlayText = $('overlay-text');
const overlayAction = $('overlay-action');

const state = {
  status: null,
  video: {width: 0, height: 0, device: ''},
  streaming: false,
  starting: false,
  decoder: null,
  codec: '',
  config: null,       // bytes SPS/PPS (Annex B) do último pacote de configuração
  waitingKey: true,
  frames: 0,
  fps: 0,
};

const bridge = new GoataiBridge('panel', {
  onEvent: onBridgeEvent,
  onBinary: onVideoPacket,
  onOpen: () => setDot(true),
  onClose: () => {
    setDot(false);
    state.streaming = false;
    resetDecoder();
    showOverlay('Ponte Android offline.\nReconectando…');
    setTimeout(connect, 1500);
  },
});

// ------------------------------------------------------------------- UI

function setDot(on) {
  $('dot').className = `dot ${on ? 'on' : 'off'}`;
  $('dot').title = on ? 'Ponte conectada' : 'Ponte offline';
}

function showOverlay(text, action = null) {
  overlay.hidden = false;
  overlayText.textContent = text;
  overlayAction.hidden = !action;
  if (action) {
    overlayAction.textContent = action.label;
    overlayAction.onclick = action.run;
  }
}

function hideOverlay() {
  overlay.hidden = true;
}

function fitCanvas() {
  const {width, height} = state.video;
  if (!width || !height) return;
  const stage = $('stage').getBoundingClientRect();
  const pad = 8;
  const scale = Math.min((stage.width - pad * 2) / width, (stage.height - pad * 2) / height);
  canvas.style.width = `${Math.max(1, Math.floor(width * scale))}px`;
  canvas.style.height = `${Math.max(1, Math.floor(height * scale))}px`;
}

new ResizeObserver(fitCanvas).observe($('stage'));

function renderStatus() {
  const st = state.status;
  if (!st) return;
  const device = $('device');
  const avd = $('avd');
  const power = $('power-emu');
  const online = (st.devices || []).filter((d) => d.state === 'device');

  device.replaceChildren(...online.map((d) => {
    const o = document.createElement('option');
    o.value = d.serial;
    o.textContent = d.serial === st.serial && state.video.device ?
        `${state.video.device} (${d.serial})` : d.serial;
    o.selected = d.serial === st.serial;
    return o;
  }));
  device.hidden = !online.length;

  const avds = st.avds || [];
  const emulatorOnline = online.some((d) => d.serial.startsWith('emulator-'));
  avd.hidden = emulatorOnline || !avds.length;
  if (!avd.hidden && avd.options.length !== avds.length) {
    avd.replaceChildren(...avds.map((name) => {
      const o = document.createElement('option');
      o.value = o.textContent = name;
      return o;
    }));
  }
  power.hidden = !st.emulator || (!emulatorOnline && !avds.length) || st.booting;
  power.textContent = emulatorOnline ? 'Desligar' : 'Ligar';
  power.classList.toggle('danger', emulatorOnline);

  if (!st.adb) {
    showOverlay('adb não encontrado.\nInstale o Android SDK (Android Studio) ou defina ANDROID_HOME.');
  } else if (st.booting) {
    showOverlay(`Iniciando o emulador ${st.emulator_avd || ''}…\nO primeiro boot pode levar um minuto.`);
  } else if (!online.length) {
    state.streaming = false;
    if (avds.length) {
      showOverlay('Nenhum Android conectado.', {label: `Ligar ${avd.value || avds[0]}`, run: startEmulator});
    } else {
      showOverlay('Nenhum Android conectado e nenhum AVD encontrado.\n' +
          'Crie um emulador no Android Studio (Device Manager) ou conecte um aparelho com depuração USB.');
    }
  } else if (!state.streaming && !state.starting) {
    startVideo();
  }
}

async function refreshStatus() {
  try {
    state.status = await bridge.call('status');
    renderStatus();
  } catch (e) {
    // a reconexão cuida
  }
}

async function startEmulator() {
  const name = $('avd').value || state.status?.avds?.[0];
  if (!name) return;
  showOverlay(`Iniciando o emulador ${name}…`);
  try {
    await bridge.call('start_emulator', {avd: name, headless: true});
  } catch (e) {
    showOverlay(`Falha ao iniciar o emulador:\n${e.message}`, {label: 'Tentar de novo', run: startEmulator});
  }
  refreshStatus();
}

async function stopEmulator() {
  showOverlay('Desligando o emulador…');
  state.streaming = false;
  resetDecoder();
  try {
    await bridge.call('stop_emulator');
  } catch (e) {
    // ignore
  }
  refreshStatus();
}

$('power-emu').addEventListener('click', () => {
  const online = (state.status?.devices || []).some(
      (d) => d.state === 'device' && d.serial.startsWith('emulator-'));
  if (online) stopEmulator();
  else startEmulator();
});

$('device').addEventListener('change', async (e) => {
  state.streaming = false;
  resetDecoder();
  await bridge.call('select_device', {serial: e.target.value}).catch(() => {});
  refreshStatus();
});

// ----------------------------------------------------------------- vídeo

async function startVideo() {
  if (!('VideoDecoder' in window)) {
    showOverlay('Este navegador não tem WebCodecs (VideoDecoder).');
    return;
  }
  state.starting = true;
  showOverlay('Conectando à tela do Android…');
  resetDecoder();
  try {
    const r = await bridge.call('video_start', {max_fps: 60, bit_rate: 8000000});
    state.streaming = true;
    if (r.device) state.video.device = r.device;
  } catch (e) {
    showOverlay(`Falha ao abrir a tela:\n${e.message}`, {label: 'Tentar de novo', run: startVideo});
  } finally {
    state.starting = false;
  }
}

function resetDecoder() {
  if (state.decoder && state.decoder.state !== 'closed') {
    try {
      state.decoder.close();
    } catch (e) {
      // ignore
    }
  }
  state.decoder = null;
  state.codec = '';
  state.waitingKey = true;
}

function hex2(n) {
  return n.toString(16).padStart(2, '0');
}

// Procura a NAL SPS (tipo 7) num buffer Annex B e monta "avc1.PPCCLL".
function avcCodecString(data) {
  for (let i = 0; i + 4 < data.length; i++) {
    let start = -1;
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1) start = i + 3;
    else if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0 && data[i + 3] === 1) start = i + 4;
    if (start < 0 || start + 3 >= data.length) continue;
    if ((data[start] & 0x1f) === 7) {
      return `avc1.${hex2(data[start + 1])}${hex2(data[start + 2])}${hex2(data[start + 3])}`;
    }
  }
  return 'avc1.42e01f';
}

function ensureDecoder() {
  const codec = avcCodecString(state.config);
  if (state.decoder && state.decoder.state === 'configured' && state.codec === codec) return;
  resetDecoder();
  state.decoder = new VideoDecoder({
    output: drawFrame,
    error: (e) => {
      console.warn('VideoDecoder:', e);
      resetDecoder();
      // Pede um keyframe novo (a ponte reenviará a configuração).
      bridge.call('video_start', {max_fps: 60, bit_rate: 8000000}).catch(() => {});
    },
  });
  state.decoder.configure({codec, optimizeForLatency: true, hardwareAcceleration: 'no-preference'});
  state.codec = codec;
  state.waitingKey = true;
}

function drawFrame(frame) {
  try {
    if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
      canvas.width = frame.displayWidth;
      canvas.height = frame.displayHeight;
      fitCanvas();
    }
    ctx.drawImage(frame, 0, 0);
    state.frames++;
    if (!overlay.hidden && state.streaming) hideOverlay();
  } finally {
    frame.close();
  }
}

function onVideoPacket(bytes) {
  if (bytes.length < 12) return;
  const flags = bytes[0];
  const isConfig = (flags & 0x40) !== 0;
  const isKey = (flags & 0x20) !== 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, 12);
  const pts = Number(view.getBigUint64(0) & ((1n << 61n) - 1n));
  const data = bytes.subarray(12);

  if (isConfig) {
    state.config = data.slice();
    ensureDecoder();
    return;
  }
  if (!state.decoder || state.decoder.state !== 'configured') return;
  if (state.waitingKey && !isKey) return;
  // Muitos quadros na fila: descarta até o próximo keyframe (latência).
  if (state.decoder.decodeQueueSize > 8 && !isKey) {
    state.waitingKey = true;
    return;
  }
  let payload = data;
  if (isKey && state.config) {
    payload = new Uint8Array(state.config.length + data.length);
    payload.set(state.config, 0);
    payload.set(data, state.config.length);
  }
  state.waitingKey = false;
  try {
    state.decoder.decode(new EncodedVideoChunk({type: isKey ? 'key' : 'delta', timestamp: pts, data: payload}));
  } catch (e) {
    console.warn('decode:', e);
    state.waitingKey = true;
  }
}

function onBridgeEvent(msg) {
  if (msg.event === 'status') {
    state.status = msg.status;
    renderStatus();
  } else if (msg.event === 'video_size') {
    state.video.width = msg.width;
    state.video.height = msg.height;
    if (msg.device) state.video.device = msg.device;
    fitCanvas();
  } else if (msg.event === 'video_end') {
    state.streaming = false;
    resetDecoder();
    showOverlay('A tela do Android foi encerrada.');
    setTimeout(refreshStatus, 1000);
  }
}

setInterval(() => {
  state.fps = state.frames;
  state.frames = 0;
  const {width, height} = state.video;
  $('info').textContent = state.streaming && width ? `${width}×${height} · ${state.fps} fps` : '';
}, 1000);

setInterval(() => {
  if (bridge.connected && !state.streaming) refreshStatus();
}, 3000);

// --------------------------------------------------------------- entrada

function toDevice(e) {
  const rect = canvas.getBoundingClientRect();
  const {width, height} = state.video;
  const x = Math.round((e.clientX - rect.left) * width / rect.width);
  const y = Math.round((e.clientY - rect.top) * height / rect.height);
  return {x: Math.max(0, Math.min(width - 1, x)), y: Math.max(0, Math.min(height - 1, y))};
}

const activePointers = new Set();

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  canvas.focus();
  if (!state.streaming || !state.video.width) return;
  if (e.pointerType === 'mouse' && e.button === 2) {
    bridge.send('key', {keycode: 4});
    return;
  }
  if (e.pointerType === 'mouse' && e.button === 1) {
    bridge.send('key', {keycode: 3});
    e.preventDefault();
    return;
  }
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  canvas.setPointerCapture(e.pointerId);
  activePointers.add(e.pointerId);
  bridge.send('touch', {action: 'down', ...toDevice(e), pointer: pointerFor(e)});
});

canvas.addEventListener('pointermove', (e) => {
  if (!activePointers.has(e.pointerId)) return;
  const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  const last = events[events.length - 1] || e;
  bridge.send('touch', {action: 'move', ...toDevice(last), pointer: pointerFor(e)});
});

function endPointer(e, action) {
  if (!activePointers.delete(e.pointerId)) return;
  bridge.send('touch', {action, ...toDevice(e), pointer: pointerFor(e)});
}

canvas.addEventListener('pointerup', (e) => endPointer(e, 'up'));
canvas.addEventListener('pointercancel', (e) => endPointer(e, 'up'));

// Mouse usa o "dedo genérico" (-2); toques reais usam o id do ponteiro.
function pointerFor(e) {
  return e.pointerType === 'mouse' ? -2 : e.pointerId;
}

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!state.streaming) return;
  const unit = e.deltaMode === 1 ? 1 : 100;
  bridge.send('scroll', {
    ...toDevice(e),
    dx: Math.max(-16, Math.min(16, -e.deltaX / unit)),
    dy: Math.max(-16, Math.min(16, -e.deltaY / unit)),
  });
}, {passive: false});

const KEYMAP = {
  Enter: 66, Backspace: 67, Delete: 112, Tab: 61, Escape: 4,
  ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22,
  Home: 122, End: 123, PageUp: 92, PageDown: 93,
};
const META_CTRL = 0x1000 | 0x2000;
const META_SHIFT = 0x1 | 0x40;

canvas.addEventListener('keydown', async (e) => {
  if (!state.streaming) return;
  if (e.isComposing || e.key === 'Dead' || e.key === 'Process') return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 'v') {
    e.preventDefault();
    try {
      const text = await navigator.clipboard.readText();
      if (text) bridge.send('paste', {text});
    } catch (err) {
      console.warn('clipboard:', err);
    }
    return;
  }
  if (ctrl && /^[a-z]$/i.test(e.key)) {
    e.preventDefault();
    bridge.send('key', {keycode: 29 + e.key.toLowerCase().charCodeAt(0) - 97, meta: META_CTRL});
    return;
  }
  if (KEYMAP[e.key] !== undefined) {
    e.preventDefault();
    bridge.send('key', {keycode: KEYMAP[e.key], meta: e.shiftKey ? META_SHIFT : 0});
    return;
  }
  if (e.key.length === 1 && !e.altKey && !ctrl) {
    e.preventDefault();
    // Caracteres fora do ASCII (acentos, emoji) vão por "colar".
    if (/^[\x20-\x7e]$/.test(e.key)) bridge.send('text', {text: e.key});
    else bridge.send('paste', {text: e.key});
  }
});

document.querySelectorAll('#nav button').forEach((b) => {
  b.addEventListener('click', () => {
    if (b.dataset.key) bridge.send('key', {keycode: Number(b.dataset.key)});
    else if (b.dataset.cmd) bridge.send(b.dataset.cmd);
    canvas.focus();
  });
});

// ------------------------------------------------- arrastar e soltar arquivos
// APK → instala; outros arquivos → /sdcard/Download (indexados na Galeria).

const dropZone = $('drop');
const toast = $('toast');
const UPLOAD_CHUNK = 1 << 20;  // 1 MiB por mensagem
let toastTimer = null;
let dragDepth = 0;
let uploading = Promise.resolve();

function showToast(text, {error = false, sticky = false} = {}) {
  clearTimeout(toastTimer);
  toast.textContent = text;
  toast.classList.toggle('error', error);
  toast.hidden = false;
  if (!sticky) toastTimer = setTimeout(() => (toast.hidden = true), error ? 8000 : 4000);
}

function hasFiles(e) {
  return [...(e.dataTransfer?.types || [])].includes('Files');
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1 << 20) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1 << 20)).toFixed(1)} MB`;
}

async function uploadFile(file, index, total) {
  const label = total > 1 ? `[${index}/${total}] ${file.name}` : file.name;
  const isApk = /\.apk$/i.test(file.name);
  const begin = await bridge.call('upload_begin', {name: file.name, size: file.size});
  try {
    for (let offset = 0; offset < file.size; offset += UPLOAD_CHUNK) {
      const data = await blobToBase64(file.slice(offset, offset + UPLOAD_CHUNK));
      await bridge.call('upload_chunk', {id: begin.id, data});
      const done = Math.min(offset + UPLOAD_CHUNK, file.size);
      showToast(`Enviando ${label}\n${formatSize(done)} de ${formatSize(file.size)} ` +
          `(${Math.round(done * 100 / Math.max(file.size, 1))}%)`, {sticky: true});
    }
    showToast(isApk ? `Instalando ${label}…` : `Copiando ${label} para Download…`, {sticky: true});
    const r = await bridge.call('upload_end', {id: begin.id}, 15 * 60 * 1000);
    return r.installed ? `✓ ${r.installed} instalado` : `✓ ${file.name} → Download`;
  } catch (e) {
    bridge.send('upload_abort', {id: begin.id});
    throw e;
  }
}

async function uploadFiles(files) {
  const results = [];
  for (const [i, file] of files.entries()) {
    try {
      results.push(await uploadFile(file, i + 1, files.length));
    } catch (e) {
      results.push(`✗ ${file.name}: ${e.message}`);
    }
  }
  const failed = results.some((r) => r.startsWith('✗'));
  showToast(results.join('\n'), {error: failed});
}

const stage = $('stage');

stage.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  dropZone.hidden = false;
});

stage.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});

stage.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropZone.hidden = true;
});

stage.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  dropZone.hidden = true;
  const files = [...e.dataTransfer.files].filter((f) => f.size > 0 || f.type);
  if (!files.length) {
    showToast('Nada para enviar (pastas não são suportadas).', {error: true});
    return;
  }
  if (!state.status?.serial) {
    showToast('Nenhum Android conectado para receber os arquivos.', {error: true});
    return;
  }
  // Envios em fila: um arrasto novo espera o anterior terminar.
  uploading = uploading.then(() => uploadFiles(files));
});

// Evita que soltar fora da área abra o arquivo no lugar do painel.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

// --------------------------------------------------- ajustes do emulador
// CPU, RAM e armazenamento do AVD (config.ini). VRAM não existe como ajuste:
// com -gpu host o Android usa a GPU do computador diretamente.

const settings = $('settings');
let settingsConfig = null;

function formatRam(mb) {
  if (mb < 1024) return `${mb} MB`;
  const gb = mb / 1024;
  return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
}

function updateSettingsOutputs() {
  $('out-cores').textContent = $('set-cores').value;
  $('out-ram').textContent = formatRam(Number($('set-ram').value));
  const shrinking = settingsConfig && Number($('set-data').value) < settingsConfig.data_gb;
  $('wipe-row').hidden = !shrinking;
  if (!shrinking) $('set-wipe').checked = false;
}

['set-cores', 'set-ram', 'set-data'].forEach((id) => $(id).addEventListener('input', updateSettingsOutputs));

async function openSettings() {
  $('settings-error').hidden = true;
  try {
    const avdSelect = $('avd');
    const args = !avdSelect.hidden && avdSelect.value ? {avd: avdSelect.value} : {};
    const c = await bridge.call('avd_config', args);
    settingsConfig = c;
    $('settings-avd').textContent = `Emulador: ${c.avd}` +
        (c.running ? ' (ligado: será reiniciado ao salvar)' : '');
    const cores = $('set-cores');
    cores.max = c.host.max_cores || c.host.cores;
    cores.value = c.cores;
    const ram = $('set-ram');
    ram.max = Math.max(1024, c.host.max_ram_mb - (c.host.max_ram_mb % 512));
    ram.value = Math.min(c.ram_mb, Number(ram.max));
    $('set-data').value = c.data_gb;
    $('set-wipe').checked = false;
    $('settings-host').textContent = `Este computador: ${c.host.cores} CPUs ` +
        `(o emulador usa no máximo ${c.host.max_cores || 6}), ` +
        `${formatRam(c.host.ram_mb)} de RAM` +
        (c.host.free_disk_gb != null ? `, ${c.host.free_disk_gb} GB livres em disco.` : '.');
    updateSettingsOutputs();
    settings.hidden = false;
  } catch (e) {
    showToast(`Ajustes indisponíveis: ${e.message}`, {error: true});
  }
}

$('settings-btn').addEventListener('click', openSettings);
$('settings-cancel').addEventListener('click', () => {
  settings.hidden = true;
});

$('settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = settingsConfig;
  if (!c) return;
  const args = {
    avd: c.avd,
    cores: Number($('set-cores').value),
    ram_mb: Number($('set-ram').value),
    data_gb: Number($('set-data').value),
    wipe: $('set-wipe').checked,
  };
  if (args.wipe && !confirm('Apagar todos os dados do Android (apps, fotos, contas)? ' +
      'Isso não pode ser desfeito.')) {
    return;
  }
  $('settings-save').disabled = true;
  try {
    await bridge.call('avd_config_set', args);
    settings.hidden = true;
    if (c.running) {
      showToast('Ajustes salvos. Reiniciando o emulador…', {sticky: true});
      state.streaming = false;
      resetDecoder();
      await bridge.call('restart_emulator', {avd: c.avd}, 180000);
      showToast('Emulador reiniciando com os novos ajustes.');
      refreshStatus();
    } else {
      showToast('Ajustes salvos. Valem quando o emulador for ligado.');
    }
  } catch (err) {
    $('settings-error').textContent = err.message;
    $('settings-error').hidden = false;
    settings.hidden = false;
  } finally {
    $('settings-save').disabled = false;
  }
});

// ------------------------------------------------------------- conexão

async function connect() {
  try {
    await bridge.open(2500);
    await refreshStatus();
  } catch (e) {
    showOverlay('Ponte Android offline.\n' +
        'O Goatai inicia a ponte ao abrir este painel; se não subir, rode\n' +
        'python3 extensions/goatai_android/bridge/goatai_android_bridge.py');
    setTimeout(connect, 2000);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.streaming) {
    bridge.send('video_stop');
    state.streaming = false;
    resetDecoder();
  } else if (!document.hidden && bridge.connected) {
    refreshStatus();
  }
});

connect();
