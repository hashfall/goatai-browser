#!/usr/bin/env python3
"""Prepara o Android SDK mínimo e um emulador para o painel Goatai Android.

Roda durante a instalação do Goatai no Windows (com o Python embutido), mas
também funciona no Linux para testes (--host linux). Não precisa de Java nem
do sdkmanager: lê os índices oficiais do Google (repository2-4.xml e
sys-img2-4.xml), baixa os pacotes, confere o SHA-1, extrai no SDK, grava um
package.xml por pacote (o Android Studio/sdkmanager reconhecem depois) e cria
o AVD "Goatai_Phone".

A licença do Android SDK precisa ter sido aceita pelo usuário antes (o
instalador mostra o texto); este script só registra a aceitação com
--accept-license.

Pacotes: platform-tools (adb), emulator (estável) e a imagem
system-images;android-35;google_apis_playstore;x86_64.
"""

import argparse
import ctypes
import hashlib
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

REPO = 'https://dl.google.com/android/repository/'
SYSIMG_REPO = REPO + 'sys-img/google_apis_playstore/'
API = 35
TAG = 'google_apis_playstore'
ABI = 'x86_64'
SYSIMG_PATH = f'system-images;android-{API};{TAG};{ABI}'
AVD_NAME = 'Goatai_Phone'
USER_AGENT = 'goatai-installer'


def say(*args):
    print(*args, flush=True)


def fail(message):
    say('')
    say(f'ERRO: {message}')
    raise SystemExit(1)


def fetch(url, timeout=60):
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def local_tag(elem):
    return elem.tag.split('}', 1)[-1]


def find_package(xml_bytes, path, host):
    """Pacote mais novo do canal estável (channel-0) com arquivo para o host."""
    root = ET.fromstring(xml_bytes)
    licenses = {l.get('id'): l for l in root.findall('license')}
    best = None
    for pkg in root.findall('remotePackage'):
        if pkg.get('path') != path:
            continue
        channel = pkg.find('channelRef')
        if channel is not None and channel.get('ref') != 'channel-0':
            continue
        archive = None
        for a in pkg.findall('archives/archive'):
            os_name = a.findtext('host-os')
            arch = a.findtext('host-arch')
            if os_name in (None, host) and arch in (None, 'x64', 'x86_64'):
                archive = a
                break
        if archive is None:
            continue
        rev = tuple(int(x.text) for x in pkg.find('revision'))
        if best is None or rev > best[0]:
            best = (rev, pkg, archive)
    if not best:
        fail(f'pacote {path} não encontrado no repositório do Google')
    rev, pkg, archive = best
    lic_ref = pkg.find('uses-license')
    lic = licenses.get(lic_ref.get('ref')) if lic_ref is not None else None
    return {
        'path': path, 'revision': rev, 'element': pkg, 'license': lic,
        'url': archive.findtext('complete/url'),
        'size': int(archive.findtext('complete/size')),
        'sha1': archive.findtext('complete/checksum'),
    }


PARALLEL_MIN = 64 << 20   # arquivos maiores que isso usam várias conexões
CONNECTIONS = 4            # o CDN do Google limita a velocidade por conexão


def sha1_file(path):
    h = hashlib.sha1()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


class Progress:
    def __init__(self, label, size):
        self.label, self.size = label, size
        self.got = 0
        self.last = -1
        self.start = time.monotonic()
        self.lock = threading.Lock()

    def add(self, n):
        with self.lock:
            self.got += n
            pct = int(self.got * 100 / self.size) if self.size else 0
            if pct != self.last and pct % 5 == 0:
                self.last = pct
                speed = self.got / max(time.monotonic() - self.start, 0.1) / (1 << 20)
                say(f'   {self.label}: {pct:3d}%  ({self.got >> 20} de {self.size >> 20} MB, '
                    f'{speed:.1f} MB/s)')


def fetch_range(url, dest, begin, end, progress):
    """Baixa os bytes [begin, end] em dest (na mesma posição), retomando em falhas."""
    pos = begin
    for attempt in range(1, 6):
        try:
            req = urllib.request.Request(url, headers={
                'User-Agent': USER_AGENT, 'Range': f'bytes={pos}-{end}'})
            with urllib.request.urlopen(req, timeout=120) as resp, open(dest, 'r+b') as f:
                if resp.status != 206:
                    raise OSError(f'servidor não aceitou Range (HTTP {resp.status})')
                f.seek(pos)
                while pos <= end:
                    chunk = resp.read(min(1 << 20, end - pos + 1))
                    if not chunk:
                        break
                    f.write(chunk)
                    pos += len(chunk)
                    progress.add(len(chunk))
            if pos > end:
                return
            raise OSError('conexão encerrada antes do fim')
        except OSError as e:
            say(f'   parte {begin >> 20}-{end >> 20} MB: {e}; retomando ({attempt}/5)')
            time.sleep(2 * attempt)
    raise OSError(f'não foi possível baixar a parte {begin}-{end}')


def download_parallel(url, dest, size, progress):
    with open(dest, 'wb') as f:
        f.truncate(size)
    step = -(-size // CONNECTIONS)
    errors = []

    def worker(b, e):
        try:
            fetch_range(url, dest, b, e, progress)
        except OSError as err:
            errors.append(err)

    threads = [threading.Thread(target=worker, args=(b, min(b + step, size) - 1), daemon=True)
               for b in range(0, size, step)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    if errors:
        raise errors[0]


def download_single(url, dest, progress):
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=120) as resp, open(dest, 'wb') as f:
        while True:
            chunk = resp.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
            progress.add(len(chunk))


def download(url, dest, size, sha1, label):
    for attempt in range(1, 4):
        progress = Progress(label, size)
        try:
            if size >= PARALLEL_MIN:
                download_parallel(url, dest, size, progress)
            else:
                download_single(url, dest, progress)
            got = sha1_file(dest)
            if got != sha1:
                raise OSError(f'SHA-1 diferente do esperado ({got})')
            return
        except (OSError, ValueError) as e:
            say(f'   falha no download ({e}); tentativa {attempt} de 3')
            time.sleep(3 * attempt)
    fail(f'não foi possível baixar {label}')


def extract(zip_path, dest_dir, top, target):
    """Extrai o conteúdo de <top>/ do zip para <target> (substitui o anterior)."""
    # Não usar tempfile.mkdtemp: desde o Python 3.13, no Windows, ele cria a
    # pasta com ACL só do dono; rodando elevado (instalador), o dono é o grupo
    # Administradores e o usuário comum ficaria sem acesso ao SDK movido.
    tmp = os.path.join(dest_dir, f'extract-{os.getpid()}-{time.time_ns()}')
    os.makedirs(tmp)
    try:
        with zipfile.ZipFile(zip_path) as z:
            z.extractall(tmp)
        src = os.path.join(tmp, top)
        if not os.path.isdir(src):
            fail(f'estrutura inesperada no pacote ({top}/ ausente)')
        if os.path.isdir(target):
            shutil.rmtree(target)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.move(src, target)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


PACKAGE_XML_HEADER = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    '<ns2:repository xmlns:ns2="http://schemas.android.com/repository/android/common/02" '
    'xmlns:ns5="http://schemas.android.com/repository/android/generic/02" '
    'xmlns:ns14="http://schemas.android.com/sdk/android/repo/sys-img2/05" '
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">')


def write_package_xml(target, pkg):
    """package.xml mínimo para o Android Studio/sdkmanager reconhecerem o pacote."""
    elem = pkg['element']
    lic = pkg['license']
    rev = elem.find('revision')
    parts = [PACKAGE_XML_HEADER]
    if lic is not None:
        text = (lic.text or '').replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
        parts.append(f'<license id="{lic.get("id")}" type="text">{text}</license>')
    is_sysimg = pkg['path'].startswith('system-images;')
    parts.append(f'<localPackage path="{pkg["path"]}" obsolete="false">')
    if is_sysimg:
        parts.append(f'<type-details xsi:type="ns14:sysImgDetailsType"><api-level>{API}</api-level>'
                     f'<tag><id>{TAG}</id><display>Google Play</display></tag>'
                     f'<vendor><id>google</id><display>Google Inc.</display></vendor>'
                     f'<abi>{ABI}</abi></type-details>')
    else:
        parts.append('<type-details xsi:type="ns5:genericDetailsType"/>')
    parts.append('<revision>' + ''.join(f'<{local_tag(x)}>{x.text}</{local_tag(x)}>' for x in rev)
                 + '</revision>')
    parts.append(f'<display-name>{elem.findtext("display-name") or pkg["path"]}</display-name>')
    if lic is not None:
        parts.append(f'<uses-license ref="{lic.get("id")}"/>')
    parts.append('</localPackage></ns2:repository>\n')
    with open(os.path.join(target, 'package.xml'), 'w', encoding='utf-8') as f:
        f.write(''.join(parts))


def accept_license(sdk, lic):
    """Registra a licença aceita no formato do sdkmanager (sdk/licenses/<id>)."""
    if lic is None:
        return
    text = lic.text or ''
    hashes = {hashlib.sha1(text.encode()).hexdigest(), hashlib.sha1(text.strip().encode()).hexdigest()}
    lic_dir = os.path.join(sdk, 'licenses')
    os.makedirs(lic_dir, exist_ok=True)
    path = os.path.join(lic_dir, lic.get('id'))
    existing = set()
    if os.path.exists(path):
        with open(path, encoding='utf-8') as f:
            existing = {l.strip() for l in f if l.strip()}
    with open(path, 'w', encoding='utf-8') as f:
        f.write('\n' + '\n'.join(sorted(existing | hashes)))


def install_package(sdk, pkg, base_url, top, target_rel, work):
    target = os.path.join(sdk, *target_rel)
    rev = '.'.join(str(x) for x in pkg['revision'])
    marker = os.path.join(target, 'package.xml')
    if os.path.exists(marker):
        try:
            current = ET.parse(marker).getroot().find('localPackage/revision')
            cur = tuple(int(x.text) for x in current)
            if cur >= pkg['revision']:
                say(f'== {pkg["path"]} {rev} já instalado')
                return
        except (ET.ParseError, AttributeError, ValueError):
            pass
    say(f'== {pkg["path"]} {rev} ({pkg["size"] >> 20} MB)')
    zip_path = os.path.join(work, os.path.basename(pkg['url']))
    download(base_url + pkg['url'], zip_path, pkg['size'], pkg['sha1'], pkg['path'])
    say('   extraindo…')
    extract(zip_path, work, top, target)
    os.remove(zip_path)
    write_package_xml(target, pkg)


def reset_acl(path):
    """Volta as permissões do SDK às herdadas da pasta do usuário (instalações
    antigas ou feitas por outro caminho podem ter ACL só de Administradores)."""
    say('== ajustando permissões do SDK…')
    subprocess.run(['icacls', path, '/reset', '/T', '/C', '/Q'],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                   creationflags=0x08000000)


def avd_home():
    for var in ('ANDROID_AVD_HOME',):
        if os.environ.get(var):
            return os.environ[var]
    base = os.environ.get('ANDROID_USER_HOME') or os.path.join(os.path.expanduser('~'), '.android')
    return os.path.join(base, 'avd')


def create_avd(sdk, cores, ram_mb):
    home = avd_home()
    avd_dir = os.path.join(home, f'{AVD_NAME}.avd')
    ini = os.path.join(home, f'{AVD_NAME}.ini')
    if os.path.exists(os.path.join(avd_dir, 'config.ini')):
        say(f'== AVD {AVD_NAME} já existe ({avd_dir})')
        return
    say(f'== criando o AVD {AVD_NAME}')
    os.makedirs(avd_dir, exist_ok=True)
    sysdir = f'system-images{os.sep}android-{API}{os.sep}{TAG}{os.sep}{ABI}{os.sep}'
    config = {
        'AvdId': AVD_NAME,
        'PlayStore.enabled': 'true',
        'abi.type': ABI,
        'avd.ini.displayname': 'Goatai Phone',
        'avd.ini.encoding': 'UTF-8',
        'disk.dataPartition.size': '6G',
        'fastboot.forceColdBoot': 'no',
        'fastboot.forceFastBoot': 'yes',
        'hw.accelerometer': 'yes',
        'hw.audioInput': 'no',
        'hw.battery': 'yes',
        'hw.camera.back': 'none',
        'hw.camera.front': 'none',
        'hw.cpu.arch': ABI,
        'hw.cpu.ncore': str(cores),
        'hw.dPad': 'no',
        'hw.device.manufacturer': 'Generic',
        'hw.device.name': 'small_phone',
        'hw.gps': 'yes',
        'hw.gpu.enabled': 'yes',
        'hw.gpu.mode': 'host',
        'hw.initialOrientation': 'portrait',
        'hw.keyboard': 'yes',
        'hw.lcd.density': '320',
        'hw.lcd.height': '1280',
        'hw.lcd.width': '720',
        'hw.mainKeys': 'no',
        'hw.ramSize': str(ram_mb),
        'hw.sdCard': 'yes',
        'hw.trackBall': 'no',
        'image.sysdir.1': sysdir,
        'runtime.network.latency': 'none',
        'runtime.network.speed': 'full',
        'sdcard.size': '512M',
        'showDeviceFrame': 'no',
        'tag.display': 'Google Play',
        'tag.id': TAG,
        'target': f'android-{API}',
        'vm.heapSize': '256',
    }
    with open(os.path.join(avd_dir, 'config.ini'), 'w', encoding='utf-8', newline='\n') as f:
        f.writelines(f'{k}={v}\n' for k, v in config.items())
    with open(ini, 'w', encoding='utf-8', newline='\n') as f:
        f.write('avd.ini.encoding=UTF-8\n'
                f'path={avd_dir}\n'
                f'path.rel=avd{os.sep}{AVD_NAME}.avd\n'
                f'target=android-{API}\n')


def set_user_env_windows(sdk):
    """ANDROID_HOME/ANDROID_SDK_ROOT e platform-tools no PATH do usuário."""
    import winreg
    tools = os.path.join(sdk, 'platform-tools')
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, 'Environment', 0,
                        winreg.KEY_READ | winreg.KEY_WRITE) as key:
        for name in ('ANDROID_HOME', 'ANDROID_SDK_ROOT'):
            winreg.SetValueEx(key, name, 0, winreg.REG_SZ, sdk)
        try:
            path, kind = winreg.QueryValueEx(key, 'Path')
        except FileNotFoundError:
            path, kind = '', winreg.REG_EXPAND_SZ
        entries = [p for p in path.split(';') if p]
        if not any(os.path.normcase(p.rstrip('\\')) == os.path.normcase(tools) for p in entries):
            entries.append(tools)
            winreg.SetValueEx(key, 'Path', 0, kind or winreg.REG_EXPAND_SZ, ';'.join(entries))
    # Avisa o Explorer e os demais programas que o ambiente mudou.
    HWND_BROADCAST, WM_SETTINGCHANGE, SMTO_ABORTIFHUNG = 0xFFFF, 0x1A, 0x2
    result = ctypes.c_ulong()
    ctypes.windll.user32.SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, 0, 'Environment',
                                             SMTO_ABORTIFHUNG, 5000, ctypes.byref(result))
    say(f'== ANDROID_HOME={sdk}; adb no PATH do usuário ({tools})')


def first_boot(sdk, timeout):
    """Primeiro boot sem janela: cria o snapshot para o painel abrir rápido."""
    exe = '.exe' if os.name == 'nt' else ''
    emulator = os.path.join(sdk, 'emulator', 'emulator' + exe)
    adb = os.path.join(sdk, 'platform-tools', 'adb' + exe)
    flags = {'creationflags': 0x08000000} if os.name == 'nt' else {}
    check = subprocess.run([emulator, '-accel-check'], capture_output=True, text=True, **flags)
    if check.returncode != 0:
        say('== aceleração de hardware indisponível agora (normal antes de reiniciar '
            'depois de ativar a Plataforma do Hipervisor); o primeiro boot fica para '
            'quando o painel Android ligar o emulador.')
        say('   ' + (check.stdout + check.stderr).strip().replace('\n', '\n   ')[:600])
        return
    say(f'== primeiro boot do {AVD_NAME} (pode levar alguns minutos)…')
    env = dict(os.environ, ANDROID_HOME=sdk, ANDROID_SDK_ROOT=sdk)
    proc = subprocess.Popen([emulator, '-avd', AVD_NAME, '-no-window', '-no-audio',
                             '-no-boot-anim', '-gpu', 'host'], env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **flags)
    start = time.monotonic()
    booted = False
    while time.monotonic() - start < timeout and proc.poll() is None:
        out = subprocess.run([adb, 'shell', 'getprop', 'sys.boot_completed'],
                             capture_output=True, text=True, **flags).stdout.strip()
        if out == '1':
            booted = True
            break
        time.sleep(3)
    if booted:
        say(f'   boot concluído em {int(time.monotonic() - start)} s; salvando o snapshot…')
        time.sleep(15)
        subprocess.run([adb, 'emu', 'kill'], capture_output=True, **flags)
        try:
            proc.wait(120)
        except subprocess.TimeoutExpired:
            proc.kill()
    else:
        say('   o emulador não terminou o boot a tempo; ele inicia pelo painel Android.')
        proc.kill()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--sdk', required=True, help='pasta do Android SDK')
    p.add_argument('--host', default='windows' if os.name == 'nt' else 'linux')
    p.add_argument('--accept-license', action='store_true',
                   help='o usuário aceitou a licença do Android SDK no instalador')
    p.add_argument('--first-boot', action='store_true', help='faz o primeiro boot do emulador')
    p.add_argument('--boot-timeout', type=int, default=600)
    p.add_argument('--no-env', action='store_true', help='não altera variáveis do usuário')
    p.add_argument('--print-license', action='store_true',
                   help='só imprime o texto da licença do Android SDK')
    args = p.parse_args()

    if args.print_license:
        repo = fetch(REPO + 'repository2-4.xml')
        lic = ET.fromstring(repo).find("license[@id='android-sdk-license']")
        sys.stdout.write(lic.text)
        return

    if not args.accept_license:
        fail('a licença do Android SDK não foi aceita (--accept-license)')
    sdk = os.path.abspath(args.sdk)
    os.makedirs(sdk, exist_ok=True)
    free = shutil.disk_usage(sdk).free
    if free < 8 << 30:
        fail(f'pouco espaço livre em {sdk}: {free >> 30} GB (são necessários ~8 GB)')

    say('Goatai: preparando o Android SDK e o emulador')
    say(f'SDK: {sdk}')
    say('== lendo os índices do Google…')
    repo = fetch(REPO + 'repository2-4.xml')
    sysimg = fetch(SYSIMG_REPO + 'sys-img2-4.xml')
    tools = find_package(repo, 'platform-tools', args.host)
    emu = find_package(repo, 'emulator', args.host)
    image = find_package(sysimg, SYSIMG_PATH, args.host)

    for pkg in (tools, emu, image):
        accept_license(sdk, pkg['license'])

    work = os.path.join(sdk, '.goatai-downloads')
    os.makedirs(work, exist_ok=True)
    try:
        install_package(sdk, tools, REPO, 'platform-tools', ['platform-tools'], work)
        install_package(sdk, emu, REPO, 'emulator', ['emulator'], work)
        install_package(sdk, image, SYSIMG_REPO, ABI,
                        ['system-images', f'android-{API}', TAG, ABI], work)
    finally:
        shutil.rmtree(work, ignore_errors=True)

    if args.host == 'windows':
        reset_acl(sdk)
    cores = max(2, min(4, (os.cpu_count() or 4) // 2))
    create_avd(sdk, cores, 2048)
    if args.host == 'windows' and not args.no_env:
        set_user_env_windows(sdk)
    if args.first_boot:
        first_boot(sdk, args.boot_timeout)
    say('')
    say('Pronto! O painel Android do Goatai já encontra o adb e o emulador Goatai_Phone.')


if __name__ == '__main__':
    pause = '--pause-on-error' in sys.argv
    if pause:
        sys.argv.remove('--pause-on-error')
    code = 0
    try:
        main()
    except KeyboardInterrupt:
        code = 1
        say('\nERRO: cancelado')
    except SystemExit as e:
        code = e.code if isinstance(e.code, int) else 1
    except Exception as e:  # noqa: BLE001 — mostrar qualquer falha ao usuário
        code = 1
        say(f'\nERRO inesperado: {e!r}')
    if code and pause:
        say('\nO Goatai foi instalado, mas a preparação do Android falhou.')
        say('Você pode tentar de novo depois pelo menu Iniciar: Goatai → Preparar Android.')
        try:
            input('Pressione Enter para fechar…')
        except EOFError:
            pass
    sys.exit(code)
