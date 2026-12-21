"""SSH adapter. dsh-oneclick owns fresh installs, systemd, Caddy and dshctl."""
import base64
import fcntl
import hashlib
import http.client
import io
import json
import os
import pwd
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zlib
from pathlib import Path

HOME = Path.home()
ROOT = os.geteuid() == 0
ONECLICK = Path("/etc/systemd/system/dsh-web.service")
DSHCTL = Path("/usr/local/bin/dshctl")
ONECLICK_COMMIT = "7899e527a27e7e24097c2ea132af2c1086b457ff"
ONECLICK_SHA256 = "1a9a26f31006c6d3408ea252920740e13fc518b1aaa97564dfd53dab7fe25bc0"
ONECLICK_URL = f"https://raw.githubusercontent.com/dsh-awesome/dsh-oneclick/{ONECLICK_COMMIT}/dsh.sh"
DATA = Path("/var/lib/dsh-web")


def require(condition, error, detail=None):
    if not condition:
        print(json.dumps({"error": error, "detail": detail}) if detail else error)
        sys.exit(1)


def clean_detail(raw):
    if not raw:
        return None
    text = raw.decode("utf-8", "replace")
    text = re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", text)
    text = re.sub(r"[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]", " ", text)
    text = re.sub(r"(?i)([?&]token=)[^\s&'\"]+", r"\1[redacted]", text)
    text = re.sub(
        r"(?i)(authorization\s*:\s*(?:bearer\s+)?|bearer\s+|(?:token|password|secret)\s*[:=]\s*)\S+",
        r"\1[redacted]",
        text,
    )
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if not lines:
        return None
    detail = " ".join(lines[-3:])
    if len(detail) > 300:
        detail = lines[-1][:300]
    return detail


def fetch_oneclick():
    try:
        with urllib.request.urlopen(ONECLICK_URL, timeout=8) as response:
            require(response.status == 200, "oneclickDownload")
            script = response.read(256 * 1024)
    except (OSError, http.client.HTTPException):
        require(False, "oneclickDownload")
    require(hashlib.sha256(script).hexdigest() == ONECLICK_SHA256, "oneclickIntegrity")
    return script


def run(*args, error, capture=False, script=None):
    try:
        result = subprocess.run(args, input=script, stdin=None if script is not None else subprocess.DEVNULL,
                                stderr=subprocess.PIPE,
                                stdout=subprocess.PIPE if capture or error == "bridge" else subprocess.DEVNULL,
                                timeout=900)
    except subprocess.TimeoutExpired:
        require(False, "timeout")
    except OSError:
        require(False, error)
    if result.returncode != 0:
        stderr = result.stderr if isinstance(result.stderr, (bytes, bytearray)) else b""
        stdout = result.stdout if isinstance(result.stdout, (bytes, bytearray)) else b""
        if error == "bridge" and re.search(rb"incompatible|engines\.dsh", stderr + b"\n" + stdout, re.I):
            require(False, "incompatible")
        detail = clean_detail(stderr) if error in ("oneclick", "configRead", "configSave") else None
        require(False, error, detail)
    return result.stdout.decode().strip() if capture else None


def deploy(task):
    require(ROOT, "sudo")
    require(Path("/run/systemd/system").is_dir() and Path("/etc/debian_version").exists(), "unsupported")
    fresh = task["kind"] == "installDsh"
    if not fresh:
        require(ONECLICK.is_file() and ONECLICK.read_text().startswith("# Managed by dsh-oneclick\n"), "configRead")
        require(DSHCTL.is_file() and not DSHCTL.is_symlink(), "configRead")
        info = DSHCTL.stat()
        require(info.st_uid == 0 and not info.st_mode & 0o022, "configRead")
        if task["kind"] == "dshConfig":
            return run(DSHCTL, "--show-config", capture=True, error="configRead")
    options = task["options"]
    user, domain, https, version = options["user"], options["domain"], options["https"], options.get("version")
    args = ["--silent", "--user", user]
    args.extend(["--domain", domain] if domain else ["--local"])
    if domain and not https:
        args.append("--http")
    if not fresh:
        args.append("--configure")
    if version:
        args.extend(["--version", version])
    if fresh:
        run("/bin/bash", "-s", "--", *args, script=fetch_oneclick(), error="oneclick")
    else:
        run(DSHCTL, *args, error="configSave")


def oneclick(expected=None):
    unit = ONECLICK.read_text()
    match = re.search(r"^Environment=DSH_BIN=(/opt/dsh-web/releases/[0-9a-f]+/node_modules/.bin/dsh)$", unit, re.M)
    user = re.search(r"^User=(root|dsh-web)$", unit, re.M)
    require(unit.startswith("# Managed by dsh-oneclick\n") and match and user, "conflict")
    require(expected is None or expected == user[1], "access")
    account = pwd.getpwnam(user[1])
    require((account.pw_uid == 0) == (user[1] == "root"), "access")
    require(os.geteuid() in (0, account.pw_uid), "access")
    if ROOT and account.pw_uid:
        os.setgroups([])
        os.setgid(account.pw_gid)
        os.setuid(account.pw_uid)
    os.environ.clear()
    os.environ.update(HOME=str(DATA), DSH_HOME=str(DATA / ".dsh"), PATH="/opt/dsh-web/node/bin:/usr/bin:/bin")
    os.chdir(DATA)
    return match[1]


def relay(user):
    import select
    import socket

    oneclick(user)
    profile = DATA / ".dsh/profiles/web"
    path = profile / ".dsh-multi-server/control.sock"
    with socket.socket(socket.AF_UNIX) as sock:
        try:
            require(path.stat().st_uid == os.geteuid(), "access")
            sock.connect(str(path))
        except (FileNotFoundError, ConnectionRefusedError):
            installed = (profile / "node_modules/@dsh-awesome/dsh-multi-server/package.json").is_file()
            print(json.dumps({"state": "inactive" if installed else "missing"}), flush=True)
            return
        print('{"state":"ready"}', flush=True)
        while True:
            for source in select.select([0, sock], [], [])[0]:
                data = os.read(0, 65536) if source == 0 else sock.recv(65536)
                if not data:
                    return
                if source == 0:
                    sock.sendall(data)
                else:
                    sys.stdout.buffer.write(data)
                    sys.stdout.buffer.flush()


def add_bridge(cli, files):
    require(cli, "unsupported")
    require(shutil.which("pnpm"), "pnpm")
    home = Path(os.environ.get("DSH_HOME", Path.home() / ".dsh"))
    require(home.is_absolute(), "access")
    packages = home / "packages"
    packages.mkdir(parents=True, exist_ok=True)
    # pnpm stores a file: reference. Keep the archive available for subsequent plugin operations.
    with tempfile.NamedTemporaryFile(dir=packages, prefix="dsh-multi-server-", suffix=".tgz", delete=False) as out:
        with tarfile.open(fileobj=out, mode="w:gz") as archive:
            for name, raw in files.items():
                info = tarfile.TarInfo("package/" + name)
                data = base64.b64decode(raw)
                info.size = len(data)
                archive.addfile(info, io.BytesIO(data))
    try:
        run(cli, "plugin", "--profile", "web", "add", out.name, error="bridge")
    except SystemExit:
        Path(out.name).unlink(missing_ok=True)
        raise
    for old in packages.glob("dsh-multi-server-*.tgz"):
        if old != Path(out.name):
            old.unlink(missing_ok=True)


def add_bridge_and_restart(files):
    # The child permanently drops to the service account. Only the parent restarts the unit.
    pid = os.fork()
    if pid == 0:
        add_bridge(oneclick(), files)
        sys.exit(0)
    if os.waitpid(pid, 0)[1] != 0:
        sys.exit(1)
    run("systemctl", "restart", "dsh-web", error="service")


def install(task):
    require(sys.platform == "linux", "unsupported")
    if task["kind"] in ("dshConfig", "configureDsh"):
        return deploy(task)
    if task["kind"] == "installDsh":
        deploy(task)
        add_bridge_and_restart(task["files"])
    elif task.get("deployment") == "oneclick":
        if task["kind"] == "startDsh":
            run("systemctl", "start", "dsh-web", error="service")
        elif task["kind"] == "updateBridge" and ROOT:
            # The running service keeps the old build until it restarts.
            add_bridge_and_restart(task["files"])
        else:
            add_bridge(oneclick(), task["files"])
    else:
        add_bridge(shutil.which("dsh"), task["files"])


def main(task):
    os.umask(0o077)
    try:
        lock = os.open(HOME, os.O_RDONLY)
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            result = install(task)
        finally:
            os.close(lock)
    except BlockingIOError:
        require(False, "busy")
    except PermissionError:
        require(False, "access")
    except (OSError, ValueError, KeyError):
        require(False, "operation")
    print(result if task["kind"] == "dshConfig" else "ok")
