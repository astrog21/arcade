"""Shared helpers for the cabinet's system scripts (config, sync, verify, update)."""
import json
import os
import re
import subprocess
import time
from datetime import datetime, timezone

EFI = '/efi'
# arcade.conf lives on the small ARCADE-CFG drive, which Windows shows like
# any USB drive (it hides the boot partition). Older sticks kept it on /efi.
CONF = '/config/arcade.conf' if os.path.exists('/config/arcade.conf') else os.path.join(EFI, 'arcade.conf')
DATA = '/data'
SECRETS = os.path.join(DATA, 'state', 'secrets.conf')
STATE = os.path.join(DATA, 'state')
CACHE = os.path.join(DATA, 'cache')
SYSTEM_DIR = os.path.join(DATA, 'system')
GAMEDB = '/opt/arcade/gamedb.json'
RUN = '/run/arcade'
SECRET_KEYS = ('WIFI_PASSWORD', 'NAS_PASSWORD', 'GITHUB_TOKEN')
KEY_RE = re.compile(r'^([A-Z][A-Z0-9_]*)=(.*)$')


def now_iso():
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def _parse(path):
    out = {}
    try:
        with open(path, encoding='utf-8-sig', errors='replace') as f:
            for line in f:
                m = KEY_RE.match(line.strip().replace('\r', ''))
                if m:
                    out[m.group(1)] = m.group(2).strip()
    except FileNotFoundError:
        pass
    return out


def config():
    """arcade.conf merged with passwords already moved into /data."""
    c = _parse(CONF)
    s = _parse(SECRETS)
    for k in SECRET_KEYS:
        if not c.get(k) or c.get(k) == '(saved)':
            c[k] = s.get(k, '')
    return c


def write_json(path, value):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(value, f, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
    try:
        os.chmod(path, 0o644)
    except OSError:
        pass


def read_json(path, default=None):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def run(cmd, check=False, **kw):
    try:
        return subprocess.run(cmd, check=check, text=True, capture_output=True, **kw)
    except subprocess.TimeoutExpired as e:
        return subprocess.CompletedProcess(cmd, 124, e.stdout or '', e.stderr or 'timed out')


def log(*a):
    print(*a, flush=True)


def current_version():
    try:
        return open(os.path.join(RUN, 'version')).read().strip()
    except OSError:
        return open('/opt/arcade/VERSION').read().strip()


def activity():
    """What the front end is doing: {'screen': ..., 'lastInput': epoch seconds}."""
    return read_json(os.path.join(RUN, 'activity.json'), {}) or {}


def wait_until_not_playing(limit=4 * 3600):
    """Background copying and downloading make games stutter: wait while
    someone is playing (checked every 30 s), up to a few hours."""
    t0 = time.time()
    while activity().get('screen') == 'playing' and time.time() - t0 < limit:
        time.sleep(30)


def idle_for():
    a = activity()
    if a.get('screen') == 'playing':
        return 0
    return time.time() - (a.get('lastInput') or 0)


def version_key(v):
    return [int(x) if x.isdigit() else x for x in re.split(r'[.\-]', v)]


NAS_MOUNT = os.path.join(RUN, 'nas')
NAS_RW_MOUNT = os.path.join(RUN, 'nas-rw')


MOUNT_ERRORS = {
    '13': 'wrong NAS user name or password (permission denied)',
    '2': 'share not found — check NAS_SHARE',
    '112': 'NAS not answering — check NAS_HOST',
    '113': 'no route to the NAS — check NAS_HOST and the network',
    '115': 'NAS not answering on file-sharing port 445',
    '111': 'NAS refused the connection — is SMB enabled on the Synology?',
    '95': 'SMB version not supported — enable SMB2/SMB3 on the Synology',
}
last_mount_error = ''


def mount_nas(c, detail=False, writable=False):
    """Mount the NAS share read-only at /run/arcade/nas (or, with writable,
    read-write at /run/arcade/nas-rw, used only for backups). Returns True on
    success (or (ok, reason) with detail=True)."""
    global last_mount_error
    target = NAS_RW_MOUNT if writable else NAS_MOUNT
    if os.path.ismount(target):
        return (True, '') if detail else True
    if not (c.get('NAS_HOST') and c.get('NAS_SHARE')):
        last_mount_error = 'NAS_HOST / NAS_SHARE not filled in'
        return (False, last_mount_error) if detail else False
    os.makedirs(target, exist_ok=True)
    cred = os.path.join(RUN, 'nas.cred')
    with open(os.open(cred, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
        f.write(f"username={c.get('NAS_USER') or 'guest'}\npassword={c.get('NAS_PASSWORD', '')}\n")
    host = c['NAS_HOST'].strip().strip('\\/')
    share = c['NAS_SHARE'].strip().strip('\\/')
    src = f"//{host}/{share}"
    last = ''
    for vers in ('3.0', '2.1', '2.0'):
        mode = 'rw,file_mode=0644,dir_mode=0755' if writable else 'ro,file_mode=0444,dir_mode=0555,cache=loose'
        r = run(['mount', '-t', 'cifs', src, target, '-o',
                 f'{mode},credentials={cred},vers={vers},iocharset=utf8,uid=0,gid=0,nobrl'])
        if r.returncode == 0:
            last_mount_error = ''
            return (True, '') if detail else True
        last = r.stderr.strip()
    m = re.search(r'error\((\d+)\)', last)
    reason = MOUNT_ERRORS.get(m.group(1), '') if m else ''
    first = next((l.strip() for l in last.splitlines() if 'error(' in l), (last.splitlines() or ['mount failed'])[0].strip())
    last_mount_error = f'{reason} [{first}]' if reason else first
    log('NAS mount failed:', last)
    return (False, last_mount_error) if detail else False


# Folders added after the first release: cabinets set up earlier have no line
# for them in arcade.conf, so they fall back to these.
NAS_DEFAULTS = {'NAS_ARTWORK': 'LaunchBox/Emulators/MAME 0.237/artwork', 'NAS_BACKUP': 'arcade/backup'}


def nas_path(c, key):
    rel = (c.get(key) or NAS_DEFAULTS.get(key, '')).strip().strip('/\\').replace('\\', '/')
    return os.path.join(NAS_MOUNT, rel) if rel else None
