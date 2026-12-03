#!/usr/bin/env python3
"""Ponte local do Goatai Android.

Liga a extensão "Goatai Android" (painel nativo do navegador) e o agente da
Goatai IA a um emulador/dispositivo Android:

- vídeo: scrcpy-server (H.264), repassado em binário via WebSocket e
  decodificado no painel com WebCodecs;
- controle: mensagens de toque/tecla/texto do protocolo do scrcpy;
- agente: adb (uiautomator dump, screencap, input, am/pm, etc.).

Só usa a biblioteca padrão. Escuta apenas em 127.0.0.1 e só aceita
WebSockets cuja Origin seja a extensão Goatai Android (páginas web não
conseguem forjar a Origin). Sai quando o processo pai (o navegador) morre.
"""

import argparse
import asyncio
import base64
import hashlib
import json
import os
import random
import re
import shlex
import shutil
import signal
import struct
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

HOST = '127.0.0.1'
PORT = int(os.environ.get('GOATAI_ANDROID_PORT', '27190'))
EXTENSION_ID = 'mapfbhmcmmlkkhlmelcnodkdkpjpecia'
ALLOWED_ORIGINS = {f'chrome-extension://{EXTENSION_ID}'} | {
    o for o in os.environ.get('GOATAI_ANDROID_ORIGINS', '').split(',') if o}

SCRCPY_VERSION = '5.0.1'
SCRCPY_SHA256 = '764eb6f79811d5211fe9df341120882ba9994c7a61b897d7bf3fb662e53bc536'
SCRCPY_URL = ('https://github.com/Genymobile/scrcpy/releases/download/'
              f'v{SCRCPY_VERSION}/scrcpy-server-v{SCRCPY_VERSION}')
SCRCPY_DEVICE_PATH = '/data/local/tmp/goatai-scrcpy-server.jar'
# Dumper próprio (ver uidump/GoataiUiDump.java): não exige tela ociosa.
UIDUMP_JAR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'goatai-uidump.jar')
UIDUMP_DEVICE_PATH = '/data/local/tmp/goatai-uidump.jar'
UI_XML_DEVICE_PATH = '/data/local/tmp/goatai_ui.xml'

DATA_DIR = os.path.join(
    os.environ.get('XDG_DATA_HOME', os.path.expanduser('~/.local/share')),
    'goatai', 'android')

WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'


def log(*args):
    print(time.strftime('%H:%M:%S'), *args, file=sys.stderr, flush=True)


# --------------------------------------------------------------------- SDK

IS_WINDOWS = os.name == 'nt'

# No Windows a ponte roda sem console (pythonw); sem esta flag cada adb.exe
# abriria uma janela de console própria.
SUBPROCESS_FLAGS = {'creationflags': 0x08000000} if IS_WINDOWS else {}  # CREATE_NO_WINDOW


def sdk_root():
    for var in ('ANDROID_HOME', 'ANDROID_SDK_ROOT'):
        path = os.environ.get(var)
        if path and os.path.isdir(path):
            return path
    candidates = [os.path.expanduser('~/Android/Sdk')]
    if IS_WINDOWS and os.environ.get('LOCALAPPDATA'):
        # Padrão do Android Studio e do instalador do Goatai no Windows.
        candidates.insert(0, os.path.join(os.environ['LOCALAPPDATA'], 'Android', 'Sdk'))
    for path in candidates:
        if os.path.isdir(path):
            return path
    return None


def find_tool(name, subdir):
    root = sdk_root()
    exe = name + '.exe' if IS_WINDOWS else name
    if root:
        path = os.path.join(root, subdir, exe)
        if os.path.isfile(path) and os.access(path, os.X_OK):
            return path
    return shutil.which(name)


ADB = find_tool('adb', 'platform-tools')
EMULATOR = find_tool('emulator', 'emulator')


async def run(*cmd, timeout=30, stdin=None):
    """Executa um comando; devolve (rc, stdout bytes, stderr str)."""
    proc = await asyncio.create_subprocess_exec(
        *cmd, stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, **SUBPROCESS_FLAGS)
    try:
        out, err = await asyncio.wait_for(proc.communicate(stdin), timeout)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        raise RuntimeError(f'tempo esgotado ({timeout}s): {" ".join(cmd[:4])}')
    return proc.returncode, out, err.decode(errors='replace').strip()


async def adb(serial, *args, timeout=30, check=True):
    if not ADB:
        raise RuntimeError('adb não encontrado (instale o Android SDK platform-tools)')
    cmd = [ADB] + (['-s', serial] if serial else []) + list(args)
    rc, out, err = await run(*cmd, timeout=timeout)
    if check and rc != 0:
        raise RuntimeError(err or out.decode(errors='replace').strip() or f'adb rc={rc}')
    return out


def scrcpy_server_path():
    """Caminho local do scrcpy-server da versão fixada (baixa se faltar)."""
    candidates = [
        os.environ.get('GOATAI_SCRCPY_SERVER', ''),
        os.path.join(DATA_DIR, f'scrcpy-server-v{SCRCPY_VERSION}'),
        '/usr/share/scrcpy/scrcpy-server',
        '/usr/local/share/scrcpy/scrcpy-server',
    ]
    for path in candidates:
        if path and os.path.isfile(path) and sha256_file(path) == SCRCPY_SHA256:
            return path
    os.makedirs(DATA_DIR, exist_ok=True)
    dest = os.path.join(DATA_DIR, f'scrcpy-server-v{SCRCPY_VERSION}')
    log('baixando', SCRCPY_URL)
    req = urllib.request.Request(SCRCPY_URL, headers={'User-Agent': 'goatai-android-bridge'})
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = resp.read()
    if hashlib.sha256(data).hexdigest() != SCRCPY_SHA256:
        raise RuntimeError('scrcpy-server baixado com SHA-256 inesperado; abortado')
    tmp = dest + '.tmp'
    with open(tmp, 'wb') as f:
        f.write(data)
    os.replace(tmp, dest)
    return dest


# ------------------------------------------------------------------- AVDs

def avd_home():
    if os.environ.get('ANDROID_AVD_HOME'):
        return os.environ['ANDROID_AVD_HOME']
    base = os.environ.get('ANDROID_USER_HOME') or os.path.join(os.path.expanduser('~'), '.android')
    return os.path.join(base, 'avd')


def avd_dir(name):
    """Pasta do AVD (o <nome>.ini pode apontar para outro lugar)."""
    ini = os.path.join(avd_home(), f'{name}.ini')
    if os.path.isfile(ini):
        for line in open(ini, encoding='utf-8', errors='replace'):
            if line.startswith('path='):
                path = line.split('=', 1)[1].strip()
                if os.path.isdir(path):
                    return path
    return os.path.join(avd_home(), f'{name}.avd')


def read_ini(path):
    values = {}
    if os.path.isfile(path):
        for line in open(path, encoding='utf-8', errors='replace'):
            if '=' in line and not line.lstrip().startswith('#'):
                k, v = line.split('=', 1)
                values[k.strip()] = v.strip()
    return values


def update_ini(path, updates):
    """Troca/insere chaves mantendo o resto do arquivo como está."""
    lines = open(path, encoding='utf-8', errors='replace').read().splitlines() \
        if os.path.isfile(path) else []
    done = set()
    for i, line in enumerate(lines):
        key = line.split('=', 1)[0].strip() if '=' in line else None
        if key in updates:
            lines[i] = f'{key}={updates[key]}'
            done.add(key)
    lines += [f'{k}={v}' for k, v in updates.items() if k not in done]
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(lines) + '\n')


def parse_size_mb(value, default_mb):
    """'6G', '6144M', '2048', '800MB', bytes → MB."""
    m = re.fullmatch(r'\s*(\d+(?:\.\d+)?)\s*([KMGT]?)B?\s*', str(value or ''), re.I)
    if not m:
        return default_mb
    n, unit = float(m.group(1)), m.group(2).upper()
    if unit == '' and n > 1 << 20:  # sem unidade e grande: bytes
        return int(n / (1 << 20))
    return int(n * {'': 1, 'K': 1 / 1024, 'M': 1, 'G': 1024, 'T': 1024 * 1024}[unit])


def host_memory_mb():
    try:
        if IS_WINDOWS:
            import ctypes

            class MemoryStatus(ctypes.Structure):
                _fields_ = [('dwLength', ctypes.c_ulong), ('dwMemoryLoad', ctypes.c_ulong),
                            ('ullTotalPhys', ctypes.c_ulonglong), ('ullAvailPhys', ctypes.c_ulonglong),
                            ('ullTotalPageFile', ctypes.c_ulonglong), ('ullAvailPageFile', ctypes.c_ulonglong),
                            ('ullTotalVirtual', ctypes.c_ulonglong), ('ullAvailVirtual', ctypes.c_ulonglong),
                            ('ullAvailExtendedVirtual', ctypes.c_ulonglong)]
            st = MemoryStatus()
            st.dwLength = ctypes.sizeof(st)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st))
            return int(st.ullTotalPhys >> 20)
        return int(os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES') >> 20)
    except (OSError, ValueError, AttributeError):
        return 8192


EMULATOR_MAX_CORES = 6


def wipe_flag(name):
    return os.path.join(DATA_DIR, f'wipe-{name}')


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 16), b''):
            h.update(chunk)
    return h.hexdigest()


# --------------------------------------------------------------- WebSocket

class WsClient:
    def __init__(self, reader, writer, kind):
        self.reader = reader
        self.writer = writer
        self.kind = kind  # 'panel' ou 'agent' (só informativo)
        self.video = False
        self.need_key = True
        self.closed = False
        self.lock = asyncio.Lock()

    async def send_frame(self, opcode, payload):
        if self.closed:
            return
        n = len(payload)
        if n < 126:
            header = struct.pack('!BB', 0x80 | opcode, n)
        elif n < 1 << 16:
            header = struct.pack('!BBH', 0x80 | opcode, 126, n)
        else:
            header = struct.pack('!BBQ', 0x80 | opcode, 127, n)
        async with self.lock:
            try:
                self.writer.write(header + payload)
                await self.writer.drain()
            except (ConnectionError, RuntimeError):
                self.closed = True

    async def send_json(self, obj):
        await self.send_frame(0x1, json.dumps(obj, ensure_ascii=False).encode())

    def buffered(self):
        transport = self.writer.transport
        return transport.get_write_buffer_size() if transport else 0

    async def read_message(self):
        """Lê uma mensagem completa: (opcode, bytes) ou None no fechamento."""
        chunks = []
        first_opcode = None
        while True:
            head = await self.reader.readexactly(2)
            fin = head[0] & 0x80
            opcode = head[0] & 0x0F
            masked = head[1] & 0x80
            n = head[1] & 0x7F
            if n == 126:
                n = struct.unpack('!H', await self.reader.readexactly(2))[0]
            elif n == 127:
                n = struct.unpack('!Q', await self.reader.readexactly(8))[0]
            if n > 32 << 20:
                raise ValueError('mensagem grande demais')
            mask = await self.reader.readexactly(4) if masked else None
            data = await self.reader.readexactly(n)
            if mask:
                data = bytes(b ^ mask[i & 3] for i, b in enumerate(data))
            if opcode == 0x8:
                return None
            if opcode == 0x9:
                await self.send_frame(0xA, data)
                continue
            if opcode == 0xA:
                continue
            if opcode != 0x0:
                first_opcode = opcode
            chunks.append(data)
            if fin:
                return first_opcode, b''.join(chunks)


async def ws_handshake(reader, writer):
    request = await asyncio.wait_for(reader.readuntil(b'\r\n\r\n'), 10)
    lines = request.decode(errors='replace').split('\r\n')
    headers = {}
    for line in lines[1:]:
        if ':' in line:
            k, v = line.split(':', 1)
            headers[k.strip().lower()] = v.strip()
    path = lines[0].split(' ')[1] if len(lines[0].split(' ')) > 1 else '/'
    origin = headers.get('origin', '')
    if origin not in ALLOWED_ORIGINS or headers.get('upgrade', '').lower() != 'websocket':
        writer.write(b'HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
        await writer.drain()
        return None
    key = headers.get('sec-websocket-key', '')
    accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
    writer.write((
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n'
        f'Connection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n').encode())
    await writer.drain()
    return path


# ------------------------------------------------------------------ scrcpy

TOUCH_ACTIONS = {'down': 0, 'up': 1, 'move': 2, 'cancel': 3}
KEY_ACTIONS = {'down': 0, 'up': 1}
POINTER_ID_GENERIC_FINGER = -2

KEYCODES = {
    'home': 3, 'back': 4, 'call': 5, 'endcall': 6, 'dpad_up': 19, 'dpad_down': 20,
    'dpad_left': 21, 'dpad_right': 22, 'dpad_center': 23, 'volume_up': 24,
    'volume_down': 25, 'power': 26, 'camera': 27, 'tab': 61, 'space': 62,
    'enter': 66, 'del': 67, 'backspace': 67, 'menu': 82, 'search': 84,
    'media_play_pause': 85, 'page_up': 92, 'page_down': 93, 'escape': 111,
    'forward_del': 112, 'delete': 112, 'move_home': 122, 'move_end': 123,
    'recents': 187, 'app_switch': 187, 'notifications': 83, 'wakeup': 224,
    'sleep': 223, 'arrowup': 19, 'arrowdown': 20, 'arrowleft': 21,
    'arrowright': 22, 'up': 19, 'down': 20, 'left': 21, 'right': 22,
}


class ScrcpySession:
    """Uma sessão do scrcpy-server (vídeo H.264 + socket de controle)."""

    def __init__(self, bridge, serial, video, options):
        self.bridge = bridge
        self.serial = serial
        self.video = video
        self.options = options
        self.proc = None
        self.port = None
        self.video_reader = None
        self.video_writer = None
        self.control_reader = None
        self.control_writer = None
        self.width = 0
        self.height = 0
        self.device_name = ''
        self.config_packet = None
        self.tasks = []
        self.closed = False
        self.clipboard_seq = 1

    async def start(self):
        jar = await asyncio.to_thread(scrcpy_server_path)
        await adb(self.serial, 'push', jar, SCRCPY_DEVICE_PATH, timeout=60)
        scid = random.getrandbits(31)
        name = f'scrcpy_{scid:08x}'
        out = await adb(self.serial, 'forward', 'tcp:0', f'localabstract:{name}')
        self.port = int(out.decode().strip().splitlines()[-1])
        opts = self.options
        args = [
            f'CLASSPATH={SCRCPY_DEVICE_PATH}', 'app_process', '/',
            'com.genymobile.scrcpy.Server', SCRCPY_VERSION,
            f'scid={scid:08x}', 'log_level=info', 'tunnel_forward=true',
            'audio=false', 'control=true', f'video={"true" if self.video else "false"}',
            'cleanup=true', 'power_off_on_close=false', 'clipboard_autosync=false',
        ]
        if self.video:
            args += [
                'video_codec=h264',
                f'max_size={int(opts.get("max_size", 0))}',
                f'max_fps={int(opts.get("max_fps", 60))}',
                f'video_bit_rate={int(opts.get("bit_rate", 8_000_000))}',
            ]
        self.proc = await asyncio.create_subprocess_exec(
            ADB, '-s', self.serial, 'shell', ' '.join(args),
            stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT, **SUBPROCESS_FLAGS)
        self.tasks.append(asyncio.create_task(self._pump_server_log()))

        # O primeiro socket recebe o byte "dummy" (túnel forward). Ordem:
        # vídeo (se houver) e depois controle; o nome do aparelho só chega no
        # primeiro socket depois que todos estiverem conectados.
        first_reader, first_writer = await self._connect_first()
        if self.video:
            self.video_reader, self.video_writer = first_reader, first_writer
            self.control_reader, self.control_writer = await asyncio.open_connection(HOST, self.port)
        else:
            self.control_reader, self.control_writer = first_reader, first_writer
        meta = await asyncio.wait_for(first_reader.readexactly(64), 10)
        self.device_name = meta.split(b'\0', 1)[0].decode(errors='replace')
        if self.video:
            codec = await self.video_reader.readexactly(4)
            if codec != b'h264':
                raise RuntimeError(f'codec inesperado: {codec!r}')
            self.tasks.append(asyncio.create_task(self._video_loop()))
        self.tasks.append(asyncio.create_task(self._drain_device_messages()))
        log('scrcpy iniciado', self.serial, self.device_name, 'video' if self.video else 'controle')

    async def _connect_first(self):
        deadline = time.monotonic() + 15
        last_error = None
        while time.monotonic() < deadline:
            if self.proc.returncode is not None:
                raise RuntimeError('scrcpy-server terminou ao iniciar (veja o log da ponte)')
            try:
                reader, writer = await asyncio.open_connection(HOST, self.port)
                dummy = await asyncio.wait_for(reader.read(1), 2)
                if dummy == b'\0':
                    return reader, writer
                writer.close()
            except (ConnectionError, OSError, asyncio.TimeoutError) as e:
                last_error = e
            await asyncio.sleep(0.15)
        raise RuntimeError(f'scrcpy-server não respondeu: {last_error}')

    async def _pump_server_log(self):
        try:
            while True:
                line = await self.proc.stdout.readline()
                if not line:
                    break
                log('[scrcpy]', line.decode(errors='replace').rstrip())
        except Exception:
            pass
        finally:
            if not self.closed:
                asyncio.create_task(self.bridge.session_ended(self))

    async def _video_loop(self):
        try:
            while True:
                header = await self.video_reader.readexactly(12)
                if header[0] & 0x80:
                    self.width, self.height = struct.unpack('!II', header[4:12])
                    await self.bridge.broadcast_video_json(
                        {'event': 'video_size', 'width': self.width, 'height': self.height,
                         'device': self.device_name})
                    continue
                size = struct.unpack('!I', header[8:12])[0]
                payload = await self.video_reader.readexactly(size)
                packet = header + payload
                is_config = bool(header[0] & 0x40)
                is_key = bool(header[0] & 0x20)
                if is_config:
                    self.config_packet = packet
                await self.bridge.broadcast_video(packet, is_config, is_key)
        except (asyncio.IncompleteReadError, ConnectionError):
            pass
        finally:
            if not self.closed:
                asyncio.create_task(self.bridge.session_ended(self))

    async def _drain_device_messages(self):
        try:
            while await self.control_reader.read(65536):
                pass
        except (ConnectionError, OSError):
            pass

    async def send_control(self, data):
        if self.closed or not self.control_writer:
            raise RuntimeError('sessão scrcpy encerrada')
        self.control_writer.write(data)
        await self.control_writer.drain()

    async def touch(self, action, x, y, pointer=POINTER_ID_GENERIC_FINGER, pressure=1.0):
        if not self.width:
            raise RuntimeError('tamanho da tela ainda desconhecido')
        p = 0xFFFF if pressure >= 1 else int(pressure * 0x10000)
        await self.send_control(struct.pack(
            '!BBqiiHHHii', 2, TOUCH_ACTIONS[action], pointer, int(x), int(y),
            self.width, self.height, p if action != 'up' else 0, 0, 0))

    async def scroll(self, x, y, dx, dy):
        def fixed(v):
            v = max(-1.0, min(1.0, v / 16))
            return 0x7FFF if v >= 1 else int(v * 0x8000)
        await self.send_control(struct.pack(
            '!BiiHHhhi', 3, int(x), int(y), self.width, self.height, fixed(dx), fixed(dy), 0))

    async def key(self, keycode, action='press', meta=0):
        actions = ['down', 'up'] if action == 'press' else [action]
        for a in actions:
            await self.send_control(struct.pack('!BBiii', 0, KEY_ACTIONS[a], keycode, 0, meta))

    async def text(self, text):
        data = text.encode()
        await self.send_control(struct.pack('!BI', 1, len(data)) + data)

    async def paste(self, text):
        data = text.encode()
        self.clipboard_seq += 1
        await self.send_control(
            struct.pack('!BqBI', 9, self.clipboard_seq, 1, len(data)) + data)

    async def simple(self, msg_type):
        await self.send_control(bytes([msg_type]))

    async def close(self):
        if self.closed:
            return
        self.closed = True
        for t in self.tasks:
            t.cancel()
        for w in (self.video_writer, self.control_writer):
            if w:
                w.close()
        if self.proc and self.proc.returncode is None:
            self.proc.kill()
            try:
                await asyncio.wait_for(self.proc.wait(), 3)
            except asyncio.TimeoutError:
                pass
        if self.port:
            try:
                await adb(self.serial, 'forward', '--remove', f'tcp:{self.port}', check=False)
            except RuntimeError:
                pass
        log('scrcpy encerrado', self.serial)


# ------------------------------------------------------------------- ponte

class Bridge:
    def __init__(self):
        self.clients = set()
        self.uploads = {}
        self.serial = None
        self.session = None
        self.session_lock = asyncio.Lock()
        self.session_stop_task = None
        self.video_options = {}
        self.emulator_proc = None
        self.emulator_avd = None
        self.booting = False
        self.refs = {}
        self.ui_size = None
        self.avd_cache = None
        self.uidump_pushed = set()

    # ----------------------------------------------------------- dispositivo

    async def devices(self):
        if not ADB:
            return []
        out = await adb(None, 'devices', timeout=10)
        devices = []
        for line in out.decode(errors='replace').splitlines()[1:]:
            parts = line.split('\t')
            if len(parts) == 2:
                devices.append({'serial': parts[0], 'state': parts[1]})
        return devices

    async def pick_serial(self):
        devices = [d for d in await self.devices() if d['state'] == 'device']
        serials = [d['serial'] for d in devices]
        if self.serial in serials:
            return self.serial
        emulators = [s for s in serials if s.startswith('emulator-')]
        self.serial = (emulators or serials or [None])[0]
        return self.serial

    async def require_serial(self):
        serial = await self.pick_serial()
        if not serial:
            raise RuntimeError('nenhum Android conectado; ligue o emulador no painel Goatai Android')
        return serial

    async def list_avds(self):
        if not EMULATOR:
            return []
        if self.avd_cache and time.monotonic() - self.avd_cache[0] < 30:
            return self.avd_cache[1]
        rc, out, _ = await run(EMULATOR, '-list-avds', timeout=15)
        avds = [l.strip() for l in out.decode(errors='replace').splitlines()
                if l.strip() and not l.startswith('INFO')]
        self.avd_cache = (time.monotonic(), avds)
        return avds

    async def status(self):
        devices = await self.devices() if ADB else []
        serial = await self.pick_serial() if ADB else None
        s = self.session
        return {
            'sdk': sdk_root(), 'adb': bool(ADB), 'emulator': bool(EMULATOR),
            'devices': devices, 'serial': serial, 'avds': await self.list_avds(),
            'booting': self.booting, 'emulator_avd': self.emulator_avd,
            'emulator_running': bool(self.emulator_proc and self.emulator_proc.returncode is None),
            'session': {'video': s.video, 'width': s.width, 'height': s.height,
                        'device': s.device_name} if s and not s.closed else None,
        }

    async def start_emulator(self, avd, headless=True):
        if not EMULATOR:
            raise RuntimeError('emulador não encontrado no Android SDK')
        avds = await self.list_avds()
        if avd not in avds:
            raise RuntimeError(f'AVD desconhecido: {avd}; disponíveis: {", ".join(avds)}')
        if self.emulator_proc and self.emulator_proc.returncode is None:
            return {'already': True}
        os.makedirs(DATA_DIR, exist_ok=True)
        # Sem janela, o modo "auto" do emulador cai em renderização por
        # software (SwiftShader/lavapipe): a UI inteira do Android é desenhada
        # pela CPU (~4 núcleos ocupados) e o snapshot é invalidado a cada
        # boot. "host" usa a GPU do computador mesmo sem janela; se falhar,
        # volta para software.
        gpu_modes = [os.environ.get('GOATAI_ANDROID_GPU', 'host')]
        if gpu_modes[0] != 'swiftshader_indirect':
            gpu_modes.append('swiftshader_indirect')
        for gpu in gpu_modes:
            logf = open(os.path.join(DATA_DIR, 'emulator.log'), 'ab')
            logf.write(f'\n=== {time.strftime("%F %T")} AVD {avd}, -gpu {gpu}\n'.encode())
            logf.flush()
            cmd = [EMULATOR, '-avd', avd, '-no-audio', '-no-boot-anim', '-gpu', gpu]
            if os.path.exists(wipe_flag(avd)):
                # O usuário diminuiu o armazenamento e aceitou apagar os dados.
                cmd.append('-wipe-data')
                os.remove(wipe_flag(avd))
                log(f'{avd}: apagando os dados (armazenamento reduzido)')
            if headless:
                cmd.append('-no-window')
            self.emulator_proc = await asyncio.create_subprocess_exec(
                *cmd, stdin=asyncio.subprocess.DEVNULL, stdout=logf, stderr=logf,
                **({'creationflags': 0x08000000 | 0x00000200} if IS_WINDOWS  # + NEW_PROCESS_GROUP
                   else {'start_new_session': True}))
            logf.close()
            try:
                # Falha de GPU derruba o emulador logo no início.
                await asyncio.wait_for(self.emulator_proc.wait(), 8)
                log(f'emulador saiu com -gpu {gpu} (rc={self.emulator_proc.returncode})')
            except asyncio.TimeoutError:
                log(f'emulador {avd} iniciado com -gpu {gpu}')
                break
        if self.emulator_proc.returncode is not None:
            raise RuntimeError('o emulador não iniciou; veja ~/.local/share/goatai/android/emulator.log')
        self.emulator_avd = avd
        self.booting = True
        asyncio.create_task(self._wait_boot())
        await self.broadcast_status()
        return {'started': True}

    async def _wait_boot(self):
        try:
            deadline = time.monotonic() + 240
            while time.monotonic() < deadline:
                if self.emulator_proc.returncode is not None:
                    break
                for d in await self.devices():
                    if d['serial'].startswith('emulator-') and d['state'] == 'device':
                        out = await adb(d['serial'], 'shell', 'getprop', 'sys.boot_completed',
                                        check=False, timeout=10)
                        if out.strip() == b'1':
                            self.serial = d['serial']
                            return
                await asyncio.sleep(1.5)
        except Exception as e:
            log('boot:', e)
        finally:
            self.booting = False
            await self.broadcast_status()

    # -------------------------------------------------------- ajustes do AVD

    async def running_avd(self):
        """Nome do AVD do emulador em uso (adb emu avd name), se houver."""
        serial = await self.pick_serial() if ADB else None
        if serial and serial.startswith('emulator-'):
            out = await adb(serial, 'emu', 'avd', 'name', check=False, timeout=10)
            name = out.decode(errors='replace').strip().splitlines()
            if name and name[0].strip() and name[0].strip() != 'OK':
                return name[0].strip()
        return None

    async def avd_config(self, avd=None):
        avds = await self.list_avds()
        running = await self.running_avd()
        name = avd or running or (avds[0] if avds else None)
        if not name or name not in avds:
            raise RuntimeError('nenhum AVD encontrado' if not avds else f'AVD desconhecido: {name}')
        cfg = read_ini(os.path.join(avd_dir(name), 'config.ini'))
        host_ram = host_memory_mb()
        return {
            'avd': name, 'avds': avds, 'running': name == running,
            'cores': min(int(cfg.get('hw.cpu.ncore') or 2), EMULATOR_MAX_CORES),
            'ram_mb': parse_size_mb(cfg.get('hw.ramSize'), 2048),
            'data_gb': round(parse_size_mb(cfg.get('disk.dataPartition.size'), 6144) / 1024, 1),
            'wipe_pending': os.path.exists(wipe_flag(name)),
            'host': {
                'cores': os.cpu_count() or 4,
                # O emulador ignora acima de 6 ("does not support more than 6 cores").
                'max_cores': min(os.cpu_count() or 4, EMULATOR_MAX_CORES),
                'ram_mb': host_ram,
                # Deixa ao menos 4 GB (ou metade, em máquinas pequenas) para o sistema.
                'max_ram_mb': max(1024, min(host_ram - 4096, int(host_ram * 0.75))),
                'free_disk_gb': round(shutil.disk_usage(avd_dir(name)).free / (1 << 30), 1)
                if os.path.isdir(avd_dir(name)) else None,
            },
        }

    async def set_avd_config(self, args):
        current = await self.avd_config(args.get('avd'))
        host = current['host']
        name = current['avd']
        cores = int(args.get('cores', current['cores']))
        ram_mb = int(args.get('ram_mb', current['ram_mb']))
        data_gb = float(args.get('data_gb', current['data_gb']))
        wipe = bool(args.get('wipe'))
        if not 1 <= cores <= host['max_cores']:
            raise RuntimeError(f'CPUs deve ficar entre 1 e {host["max_cores"]}')
        if not 1024 <= ram_mb <= host['max_ram_mb']:
            raise RuntimeError(f'RAM deve ficar entre 1024 e {host["max_ram_mb"]} MB')
        if not 2 <= data_gb <= 512:
            raise RuntimeError('armazenamento deve ficar entre 2 e 512 GB')
        grow_gb = data_gb - current['data_gb']
        if host.get('free_disk_gb') is not None and grow_gb > host['free_disk_gb'] - 2:
            raise RuntimeError(f'pouco espaço em disco ({host["free_disk_gb"]} GB livres)')
        if data_gb < current['data_gb'] and not wipe:
            raise RuntimeError('para diminuir o armazenamento é preciso apagar os dados do Android')
        update_ini(os.path.join(avd_dir(name), 'config.ini'), {
            'hw.cpu.ncore': str(cores),
            'hw.ramSize': str(ram_mb),
            'disk.dataPartition.size': f'{data_gb:g}G',
        })
        if wipe:
            os.makedirs(DATA_DIR, exist_ok=True)
            open(wipe_flag(name), 'w').close()
        log(f'{name}: {cores} CPUs, {ram_mb} MB de RAM, {data_gb:g} GB'
            + (' (dados serão apagados)' if wipe else ''))
        self.avd_cache = None
        return {**await self.avd_config(name), 'saved': True}

    async def restart_emulator(self, avd=None):
        name = avd or await self.running_avd()
        if not name:
            raise RuntimeError('nenhum emulador em uso para reiniciar')
        await self.stop_emulator()
        # Espera o emulador sair de fato antes de religar.
        for _ in range(30):
            if not any(d['serial'].startswith('emulator-') for d in await self.devices()):
                break
            await asyncio.sleep(1)
        if self.emulator_proc and self.emulator_proc.returncode is None:
            try:
                await asyncio.wait_for(self.emulator_proc.wait(), 20)
            except asyncio.TimeoutError:
                pass
        self.emulator_proc = None
        return await self.start_emulator(name)

    async def stop_emulator(self):
        serial = await self.pick_serial()
        if serial and serial.startswith('emulator-'):
            await self.close_session()
            await adb(serial, 'emu', 'kill', check=False, timeout=15)
        elif self.emulator_proc and self.emulator_proc.returncode is None:
            self.emulator_proc.terminate()
        self.emulator_avd = None
        await asyncio.sleep(1)
        await self.broadcast_status()
        return {'stopped': True}

    # ----------------------------------------------------------------- sessão

    async def ensure_session(self, video):
        async with self.session_lock:
            serial = await self.require_serial()
            s = self.session
            if s and not s.closed and s.serial == serial and (s.video or not video):
                return s
            if s:
                await s.close()
            self.session = ScrcpySession(self, serial, video, self.video_options)
            try:
                await self.session.start()
            except Exception:
                await self.session.close()
                self.session = None
                raise
            return self.session

    async def close_session(self):
        async with self.session_lock:
            if self.session:
                await self.session.close()
                self.session = None

    async def session_ended(self, session):
        await session.close()
        if self.session is session:
            self.session = None
            await self.broadcast_video_json({'event': 'video_end'})
            await self.broadcast_status()

    def video_clients(self):
        return [c for c in self.clients if c.video and not c.closed]

    async def broadcast_video_json(self, obj):
        for c in self.video_clients():
            await c.send_json(obj)

    async def broadcast_video(self, packet, is_config, is_key):
        for c in self.video_clients():
            if is_config:
                await c.send_frame(0x2, packet)
                continue
            if c.buffered() > (4 << 20):
                c.need_key = True  # cliente lento: pula até o próximo keyframe
                continue
            if c.need_key and not is_key:
                continue
            c.need_key = False
            await c.send_frame(0x2, packet)

    async def broadcast_status(self):
        st = await self.status()
        for c in list(self.clients):
            await c.send_json({'event': 'status', 'status': st})

    def schedule_session_stop(self):
        if self.session_stop_task:
            self.session_stop_task.cancel()

        async def stop_later():
            await asyncio.sleep(15)
            if not self.video_clients():
                await self.close_session()

        self.session_stop_task = asyncio.create_task(stop_later())

    async def video_start(self, client, args):
        opts = {k: args[k] for k in ('max_size', 'max_fps', 'bit_rate') if k in args}
        if opts and opts != self.video_options and self.session and self.session.video:
            await self.close_session()
        self.video_options = opts or self.video_options
        client.video = True
        client.need_key = True
        s = await self.ensure_session(video=True)
        if s.width:
            await client.send_json({'event': 'video_size', 'width': s.width,
                                    'height': s.height, 'device': s.device_name})
        if s.config_packet:
            await client.send_frame(0x2, s.config_packet)
        await s.simple(17)  # RESET_VIDEO: força um keyframe novo
        return {'width': s.width, 'height': s.height, 'device': s.device_name}

    # ------------------------------------------------------------ agente (adb)

    async def shell(self, cmd, timeout=30):
        serial = await self.require_serial()
        return (await adb(serial, 'shell', cmd, timeout=timeout)).decode(errors='replace')

    async def display_info(self):
        """(largura, altura, rotação) da tela na orientação atual."""
        out = await self.shell('wm size; dumpsys input | grep -m1 SurfaceOrientation || true')
        sizes = re.findall(r'(\d+)x(\d+)', out)
        w, h = map(int, sizes[-1])
        m = re.search(r'SurfaceOrientation:\s*(\d)', out)
        rotation = int(m.group(1)) if m else 0
        if rotation in (1, 3):
            w, h = h, w
        return w, h, rotation

    async def screen_size(self):
        w, h, _ = await self.display_info()
        return w, h

    async def dump_xml(self):
        serial = await self.require_serial()
        w, h, rotation = await self.display_info()
        self.ui_size = (w, h)
        if os.path.isfile(UIDUMP_JAR):
            if serial not in self.uidump_pushed:
                await adb(serial, 'push', UIDUMP_JAR, UIDUMP_DEVICE_PATH, timeout=30)
                self.uidump_pushed.add(serial)
            xml = await adb(serial, 'exec-out',
                            f'rm -f {UI_XML_DEVICE_PATH}; '
                            f'CLASSPATH=/system/framework/uiautomator.jar:{UIDUMP_DEVICE_PATH} '
                            f'app_process / GoataiUiDump {UI_XML_DEVICE_PATH} {rotation} {w} {h} '
                            f'>/dev/null 2>&1; cat {UI_XML_DEVICE_PATH} 2>/dev/null',
                            timeout=30, check=False)
            if xml.strip().startswith(b'<?xml'):
                return xml
            self.uidump_pushed.discard(serial)  # reenvia o jar na próxima vez
        # Alternativa: uiautomator padrão (exige tela ociosa).
        return await adb(serial, 'exec-out',
                         f'rm -f {UI_XML_DEVICE_PATH}; '
                         f'uiautomator dump {UI_XML_DEVICE_PATH} >/dev/null 2>&1 && '
                         f'cat {UI_XML_DEVICE_PATH}', timeout=30, check=False)

    async def foreground(self):
        out = await self.shell("dumpsys window | grep -E 'mCurrentFocus=Window'", timeout=10)
        m = re.search(r'([a-zA-Z][a-zA-Z0-9_.]+)/([a-zA-Z0-9_.$]+)', out)
        return f'{m.group(1)}/{m.group(2)}' if m else ''

    async def ui_dump(self, full=False):
        xml = b''
        for attempt in range(3):
            xml = await self.dump_xml()
            if xml.strip().startswith(b'<?xml'):
                break
            if attempt == 0:
                # "null root node": tela apagada/sem janela em foco. Acorda.
                await self.shell('input keyevent 224')
            await asyncio.sleep(0.8)
        if not xml.strip().startswith(b'<?xml'):
            raise RuntimeError('uiautomator dump falhou (tela apagada ou em animação); '
                               'tente android_key {"key":"wakeup"} ou android_screenshot')
        root = ET.fromstring(xml)
        lines = []
        self.refs = {}
        n = 0
        for node in root.iter('node'):
            a = node.attrib
            m = re.match(r'\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]', a.get('bounds', ''))
            if not m:
                continue
            x1, y1, x2, y2 = map(int, m.groups())
            if x2 <= x1 or y2 <= y1:
                continue
            text = a.get('text', '').strip()
            desc = a.get('content-desc', '').strip()
            cls = a.get('class', '').rsplit('.', 1)[-1]
            rid = a.get('resource-id', '').split(':id/')[-1]
            flags = [f for f in ('clickable', 'long-clickable', 'checkable', 'scrollable')
                     if a.get(f) == 'true']
            editable = 'EditText' in cls or a.get('focusable') == 'true' and 'Edit' in cls
            interesting = full or text or desc or flags or editable
            if not interesting:
                continue
            n += 1
            ref = f'a{n}'
            cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
            self.refs[ref] = {'x': cx, 'y': cy, 'bounds': [x1, y1, x2, y2], 'editable': editable}
            parts = [f'[{ref}]', cls or 'View']
            if text:
                parts.append(json.dumps(text[:120], ensure_ascii=False))
            if desc and desc != text:
                parts.append(f'desc={json.dumps(desc[:120], ensure_ascii=False)}')
            if rid:
                parts.append(f'id={rid}')
            states = []
            if editable:
                states.append('editável')
            if a.get('password') == 'true':
                states.append('senha')
            if a.get('checked') == 'true':
                states.append('marcado')
            if a.get('selected') == 'true':
                states.append('selecionado')
            if a.get('focused') == 'true':
                states.append('foco')
            if a.get('enabled') == 'false':
                states.append('desabilitado')
            states += [f.replace('long-clickable', 'long') for f in flags]
            if states:
                parts.append(' '.join(states))
            parts.append(f'@{cx},{cy}')
            lines.append(' '.join(parts))
        header = []
        fg = await self.foreground()
        if fg:
            header.append(f'App em primeiro plano: {fg}')
        if self.ui_size:
            header.append(f'Tela: {self.ui_size[0]}x{self.ui_size[1]} px')
        return '\n'.join(header + lines[:400] + (
            [f'… {len(lines) - 400} elementos omitidos'] if len(lines) > 400 else []))

    def point(self, args):
        ref = args.get('ref')
        if ref:
            if ref not in self.refs:
                raise RuntimeError(f'ref {ref} não existe; faça android_ui de novo')
            return self.refs[ref]['x'], self.refs[ref]['y']
        if 'x' in args and 'y' in args:
            return int(args['x']), int(args['y'])
        raise RuntimeError('informe "ref" (de android_ui) ou "x" e "y"')

    async def screenshot(self):
        serial = await self.require_serial()
        png = await adb(serial, 'exec-out', 'screencap -p', timeout=20)
        if not png.startswith(b'\x89PNG'):
            raise RuntimeError('screencap falhou')
        w, h = struct.unpack('!II', png[16:24])
        return {'image': 'data:image/png;base64,' + base64.b64encode(png).decode(),
                'width': w, 'height': h}

    async def input_text(self, text):
        """Digita texto. ASCII via `input text`; o resto via colar (scrcpy)."""
        if all(32 <= ord(ch) < 127 for ch in text):
            # `input text` interpreta %s como espaço; escapa para o shell.
            chunks = [text[i:i + 80] for i in range(0, len(text), 80)]
            for chunk in chunks:
                escaped = chunk.replace('%', '\\%').replace(' ', '%s')
                await self.shell(f'input text {shlex.quote(escaped)}')
            return 'input'
        s = await self.ensure_session(video=bool(self.session and self.session.video))
        await s.paste(text)
        return 'colar'

    async def agent(self, cmd, args):
        """Comandos usados pelas ferramentas android_* da Goatai IA."""
        if cmd == 'ui':
            return {'ui': await self.ui_dump(bool(args.get('full')))}
        if cmd == 'screenshot':
            return await self.screenshot()
        if cmd == 'tap':
            x, y = self.point(args)
            if args.get('long'):
                await self.shell(f'input swipe {x} {y} {x} {y} {int(args.get("ms", 800))}')
            elif args.get('double'):
                await self.shell(f'input tap {x} {y}; input tap {x} {y}')
            else:
                await self.shell(f'input tap {x} {y}')
            await asyncio.sleep(0.6)
            return {'x': x, 'y': y}
        if cmd == 'swipe':
            ms = int(args.get('ms', 350))
            if 'direction' in args:
                w, h = self.ui_size or await self.screen_size()
                amount = float(args.get('amount', 0.6))
                cx, cy = w // 2, h // 2
                if args.get('ref') in self.refs:
                    cx, cy = self.refs[args['ref']]['x'], self.refs[args['ref']]['y']
                dx = int(w * amount / 2)
                dy = int(h * amount / 2)
                d = args['direction']
                # "down" = ver mais conteúdo abaixo (dedo sobe).
                vec = {'down': (0, dy), 'up': (0, -dy), 'right': (dx, 0), 'left': (-dx, 0)}[d]
                x1, y1 = cx + vec[0], cy + vec[1]
                x2, y2 = cx - vec[0], cy - vec[1]
            else:
                x1, y1, x2, y2 = (int(args[k]) for k in ('x1', 'y1', 'x2', 'y2'))
            await self.shell(f'input swipe {x1} {y1} {x2} {y2} {ms}')
            await asyncio.sleep(0.6)
            return {'from': [x1, y1], 'to': [x2, y2]}
        if cmd == 'type':
            if args.get('ref') or ('x' in args and 'y' in args):
                x, y = self.point(args)
                await self.shell(f'input tap {x} {y}')
                await asyncio.sleep(0.4)
            if args.get('clear'):
                await self.shell('input keycombination 113 29 2>/dev/null || '
                                 'input keyevent --longpress 67')
                await self.shell('input keyevent 67')
            how = await self.input_text(str(args.get('text', '')))
            if args.get('submit'):
                await self.shell('input keyevent 66')
            await asyncio.sleep(0.4)
            return {'via': how}
        if cmd == 'key':
            keys = str(args.get('key', '')).split()
            codes = []
            for k in keys:
                code = KEYCODES.get(k.lower().replace('-', '_'))
                if code is None and k.isdigit():
                    code = int(k)
                if code is None and re.fullmatch(r'KEYCODE_[A-Z0-9_]+', k):
                    code = k
                if code is None:
                    raise RuntimeError(f'tecla desconhecida: {k}')
                codes.append(str(code))
            times = max(1, min(int(args.get('times', 1)), 20))
            await self.shell('input keyevent ' + ' '.join(codes * times))
            await asyncio.sleep(0.5)
            return {'keys': codes}
        if cmd == 'apps':
            flt = str(args.get('filter', '')).lower()
            out = await self.shell('pm list packages' + ('' if args.get('all') else ' -3'))
            pkgs = sorted(l.split(':', 1)[1] for l in out.splitlines() if ':' in l)
            if flt:
                pkgs = [p for p in pkgs if flt in p.lower()]
            return {'packages': pkgs[:300]}
        if cmd == 'open_app':
            pkg = str(args.get('package', '')).strip()
            if not re.fullmatch(r'[A-Za-z0-9_.]+', pkg):
                raise RuntimeError('package inválido (use android_apps para listar)')
            out = await self.shell(f'monkey -p {pkg} -c android.intent.category.LAUNCHER 1')
            if 'No activities found' in out or 'Error' in out:
                raise RuntimeError(out.strip()[-300:])
            await asyncio.sleep(1.5)
            return {'package': pkg}
        if cmd == 'open_url':
            url = str(args.get('url', ''))
            if not re.match(r'^[a-zA-Z][a-zA-Z0-9+.-]*:', url):
                raise RuntimeError('url inválida')
            await self.shell(f'am start -a android.intent.action.VIEW -d {shlex.quote(url)}')
            await asyncio.sleep(1.5)
            return {'url': url}
        if cmd == 'shell':
            out = await self.shell(str(args.get('cmd', '')), timeout=int(args.get('timeout', 30)))
            return {'output': out[-8000:]}
        if cmd == 'install_apk':
            path = os.path.expanduser(str(args.get('path', '')))
            if not os.path.isfile(path):
                raise RuntimeError(f'arquivo não encontrado: {path}')
            out = await adb(await self.require_serial(), 'install', '-r', path, timeout=300)
            return {'output': out.decode(errors='replace')[-2000:]}
        if cmd == 'wait_for':
            text = str(args.get('text', '')).lower()
            gone = bool(args.get('gone'))
            timeout = min(float(args.get('timeout', 10)), 60)
            deadline = time.monotonic() + timeout
            while True:
                ui = await self.ui_dump()
                found = text in ui.lower()
                if found != gone:
                    return {'found': found, 'ui': ui}
                if time.monotonic() > deadline:
                    raise RuntimeError(f'tempo esgotado esperando "{text}"' +
                                       (' sumir' if gone else ''))
                await asyncio.sleep(1)
        raise RuntimeError(f'comando android desconhecido: {cmd}')

    # -------------------------------------------------------------- comandos

    # ------------------------------------------------------ envio de arquivos
    # O painel manda o arquivo em pedaços (base64) e a ponte grava num
    # temporário; no fim: APK → adb install; outros → /sdcard/Download.

    async def upload_begin(self, client, args):
        name = os.path.basename(str(args.get('name', '')).replace('\\', '/')).strip()
        name = re.sub(r'[\x00-\x1f/]', '_', name).lstrip('.') or 'arquivo'
        size = int(args.get('size', 0))
        if size > (4 << 30):
            raise RuntimeError('arquivo grande demais (máx. 4 GB)')
        await self.require_serial()
        updir = os.path.join(DATA_DIR, 'uploads')
        os.makedirs(updir, exist_ok=True)
        upload_id = f'{int(time.time() * 1000)}{random.getrandbits(24):06x}'
        # Mantém a extensão: o `adb install` recusa arquivos sem ".apk".
        ext = os.path.splitext(name)[1].lower()
        path = os.path.join(updir, upload_id + (ext if re.fullmatch(r'\.[a-z0-9]{1,8}', ext) else ''))
        self.uploads[upload_id] = {
            'name': name, 'size': size, 'path': path, 'written': 0,
            'file': open(path, 'wb'), 'client': client,
        }
        return {'id': upload_id, 'name': name}

    async def upload_chunk(self, args):
        up = self.uploads.get(str(args.get('id')))
        if not up:
            raise RuntimeError('envio desconhecido ou cancelado')
        data = base64.b64decode(args.get('data', ''))
        up['file'].write(data)
        up['written'] += len(data)
        if up['written'] > up['size']:
            self.upload_discard(str(args.get('id')))
            raise RuntimeError('arquivo maior que o anunciado')
        return {'written': up['written']}

    def upload_discard(self, upload_id):
        up = self.uploads.pop(upload_id, None)
        if up:
            up['file'].close()
            try:
                os.remove(up['path'])
            except OSError:
                pass

    async def upload_end(self, args):
        upload_id = str(args.get('id'))
        up = self.uploads.get(upload_id)
        if not up:
            raise RuntimeError('envio desconhecido ou cancelado')
        up['file'].close()
        try:
            if up['written'] != up['size']:
                raise RuntimeError(f'envio incompleto ({up["written"]} de {up["size"]} bytes)')
            serial = await self.require_serial()
            name = up['name']
            if name.lower().endswith('.apk') and not args.get('no_install'):
                rc, out, err = await run(ADB, '-s', serial, 'install', '-r', '-t', up['path'],
                                         timeout=600)
                text = (out.decode(errors='replace') + '\n' + err).strip()
                if rc != 0 or 'Success' not in text:
                    reason = re.findall(r'(?:Failure|Error|error)[^\n]*', text)
                    raise RuntimeError(f'falha ao instalar {name}: '
                                       f'{(reason[-1] if reason else text)[-300:]}')
                return {'installed': name}
            dest = f'/sdcard/Download/{name}'
            await adb(serial, 'push', up['path'], dest, timeout=600)
            # Indexa no MediaStore (Galeria, Arquivos). Pelo scrcpy quando há
            # sessão (SCAN_FILE); senão pelo broadcast clássico.
            s = self.session
            if s and not s.closed:
                data = dest.encode()
                await s.send_control(struct.pack('!BI', 22, len(data)) + data)
            else:
                await self.shell('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE '
                                 f'-d {shlex.quote("file://" + dest)} >/dev/null 2>&1 || true')
            return {'pushed': dest}
        finally:
            self.upload_discard(upload_id)

    async def handle_command(self, client, msg):
        cmd = msg.get('cmd')
        args = msg.get('args') or {}
        if cmd == 'status':
            return await self.status()
        if cmd == 'start_emulator':
            return await self.start_emulator(str(args.get('avd', '')), args.get('headless', True))
        if cmd == 'avd_config':
            return await self.avd_config(args.get('avd'))
        if cmd == 'avd_config_set':
            return await self.set_avd_config(args)
        if cmd == 'restart_emulator':
            return await self.restart_emulator(args.get('avd'))
        if cmd == 'stop_emulator':
            return await self.stop_emulator()
        if cmd == 'select_device':
            self.serial = args.get('serial')
            await self.close_session()
            await self.broadcast_status()
            return {'serial': await self.pick_serial()}
        if cmd == 'video_start':
            return await self.video_start(client, args)
        if cmd == 'video_stop':
            client.video = False
            self.schedule_session_stop()
            return {}
        s = self.session
        if cmd in ('touch', 'scroll', 'key', 'text', 'paste', 'rotate', 'notifications',
                   'back_or_screen_on'):
            if not s or s.closed:
                raise RuntimeError('sem sessão de vídeo/controle')
            if cmd == 'touch':
                await s.touch(args['action'], args['x'], args['y'],
                              int(args.get('pointer', POINTER_ID_GENERIC_FINGER)))
            elif cmd == 'scroll':
                await s.scroll(args['x'], args['y'], float(args.get('dx', 0)),
                               float(args.get('dy', 0)))
            elif cmd == 'key':
                code = args.get('keycode')
                if isinstance(code, str):
                    code = KEYCODES[code]
                await s.key(int(code), args.get('action', 'press'), int(args.get('meta', 0)))
            elif cmd == 'text':
                await s.text(str(args.get('text', '')))
            elif cmd == 'paste':
                await s.paste(str(args.get('text', '')))
            elif cmd == 'rotate':
                await s.simple(11)
            elif cmd == 'notifications':
                await s.simple(5)
            elif cmd == 'back_or_screen_on':
                await s.send_control(bytes([4, 0]))
                await s.send_control(bytes([4, 1]))
            return {}
        if cmd == 'upload_begin':
            return await self.upload_begin(client, args)
        if cmd == 'upload_chunk':
            return await self.upload_chunk(args)
        if cmd == 'upload_end':
            return await self.upload_end(args)
        if cmd == 'upload_abort':
            self.upload_discard(str(args.get('id')))
            return {}
        if cmd == 'agent':
            return await self.agent(str(args.get('cmd', '')), args.get('args') or {})
        raise RuntimeError(f'comando desconhecido: {cmd}')

    async def handle_client(self, reader, writer):
        try:
            path = await ws_handshake(reader, writer)
        except Exception:
            writer.close()
            return
        if path is None:
            writer.close()
            return
        client = WsClient(reader, writer, 'agent' if 'agent' in path else 'panel')
        self.clients.add(client)
        try:
            while True:
                msg = await client.read_message()
                if msg is None:
                    break
                opcode, data = msg
                if opcode != 0x1:
                    continue
                try:
                    req = json.loads(data)
                except ValueError:
                    continue
                asyncio.create_task(self.respond(client, req))
        except (asyncio.IncompleteReadError, ConnectionError, ValueError):
            pass
        finally:
            client.closed = True
            self.clients.discard(client)
            for upload_id, up in list(self.uploads.items()):
                if up['client'] is client:
                    self.upload_discard(upload_id)
            if client.video:
                self.schedule_session_stop()
            writer.close()

    async def respond(self, client, req):
        rid = req.get('id')
        try:
            result = await self.handle_command(client, req)
            reply = {'id': rid, 'ok': True, 'result': result}
        except Exception as e:  # noqa: BLE001 — erro vai para a extensão
            reply = {'id': rid, 'ok': False, 'error': str(e) or e.__class__.__name__}
        if rid is not None:
            await client.send_json(reply)

    async def shutdown(self):
        await self.close_session()
        # Emulador iniciado pela ponte não fica rodando invisível.
        if self.emulator_proc and self.emulator_proc.returncode is None:
            serial = await self.pick_serial()
            if serial and serial.startswith('emulator-'):
                await adb(serial, 'emu', 'kill', check=False, timeout=10)
            try:
                await asyncio.wait_for(self.emulator_proc.wait(), 10)
            except asyncio.TimeoutError:
                self.emulator_proc.kill()


def pid_alive(pid):
    """Verifica se o processo existe (Windows não reparenta filhos)."""
    if not pid:
        return False
    if os.name == 'nt':
        import ctypes

        PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
        STILL_ACTIVE = 259
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False,
                                      int(pid))
        if not handle:
            return False
        try:
            code = ctypes.c_ulong()
            if not kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
                return False
            return code.value == STILL_ACTIVE
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


async def watch_parent(parent, stop):
    while not stop.is_set():
        if parent and not pid_alive(parent):
            log('navegador encerrado; saindo')
            stop.set()
            return
        await asyncio.sleep(2)


async def watch_pid(pid, stop):
    while not stop.is_set():
        if not pid_alive(pid):
            log(f'processo {pid} encerrado; saindo')
            stop.set()
            return
        await asyncio.sleep(2)


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--watch-parent', action='store_true',
                        help='sai quando o processo pai terminar')
    parser.add_argument('--parent-pid', type=int, default=0,
                        help='sai quando esse processo (o navegador) terminar')
    parser.add_argument('--log-file', default=None,
                        help='grava o log nesse arquivo (padrão com --watch-parent: '
                             '~/.local/share/goatai/android/bridge.log)')
    opts = parser.parse_args()
    watching = opts.watch_parent or opts.parent_pid
    log_file = opts.log_file or (os.path.join(DATA_DIR, 'bridge.log') if watching else None)
    if log_file:
        os.makedirs(os.path.dirname(log_file), exist_ok=True)
        sys.stderr = open(log_file, 'a', buffering=1, encoding='utf-8')

    bridge = Bridge()
    try:
        server = await asyncio.start_server(bridge.handle_client, HOST, PORT)
    except OSError as e:
        log(f'porta {PORT} ocupada ({e}); outra ponte já está rodando')
        return
    log(f'ponte Goatai Android em ws://{HOST}:{PORT} (adb={ADB}, emulator={EMULATOR})')
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except (NotImplementedError, AttributeError, RuntimeError):
            # Windows (ProactorEventLoop) não suporta add_signal_handler;
            # o vigia do processo pai encerra a ponte quando o navegador sai.
            pass
    if opts.parent_pid:
        asyncio.create_task(watch_pid(opts.parent_pid, stop))
    elif opts.watch_parent:
        asyncio.create_task(watch_parent(os.getppid(), stop))
    await stop.wait()
    # Fecha os clientes antes: no Python 3.12+ wait_closed() espera todas as
    # conexões terminarem.
    server.close()
    for c in list(bridge.clients):
        c.closed = True
        c.writer.close()
    try:
        await asyncio.wait_for(bridge.shutdown(), 20)
    except asyncio.TimeoutError:
        log('encerramento demorou; saindo assim mesmo')


if __name__ == '__main__':
    asyncio.run(main())
