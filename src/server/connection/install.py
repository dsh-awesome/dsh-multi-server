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
ONECLICK_COMMIT = "7899e527a27e7e24097c2ea132af2c1086b457ff"
ONECLICK_SHA256 = "1a9a26f31006c6d3408ea252920740e13fc518b1aaa97564dfd53dab7fe25bc0"
ONECLICK_URL = f"https://raw.githubusercontent.com/dsh-awesome/dsh-oneclick/{ONECLICK_COMMIT}/dsh.sh"
DATA = Path("/var/lib/dsh-web")


def require(condition, error):
    if not condition:
        print(error)
        sys.exit(1)


def fetch_oneclick():
    try:
        with urllib.request.urlopen(ONECLICK_URL, timeout=8) as response:
            require(response.status == 200 and response.geturl() == ONECLICK_URL, "oneclickDownload")
            script = response.read(256 * 1024)
    except (OSError, http.client.HTTPException):
        require(False, "oneclickDownload")
    require(hashlib.sha256(script).hexdigest() == ONECLICK_SHA256, "oneclickIntegrity")
    return script


def run(*args, error, capture=False, script=None):
    try:
        result = subprocess.run(args, input=script, stdin=None if script is not None else subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
                                timeout=900)
    except subprocess.TimeoutExpired:
        require(False, "timeout")
    except OSError:
        require(False, error)
    if error == "configSave" and result.returncode == 3:
        require(False, "staleConfig")
    require(result.returncode == 0, error)
    return result.stdout.decode().strip() if capture else None


def deploy(task):
    require(ROOT, "sudo")
    require(Path("/run/systemd/system").is_dir() and Path("/etc/debian_version").exists(), "unsupported")
    fresh = task["kind"] == "installDsh"
    if fresh:
        require(not ONECLICK.exists(), "conflict")
    else:
        require(ONECLICK.is_file() and ONECLICK.read_text().startswith("# Managed by dsh-oneclick\n"), "configRead")
    bash = ("/bin/bash", "-s", "--")
    if task["kind"] == "dshConfig":
        return run(*bash, "--show-config", script=fetch_oneclick(), capture=True, error="configRead")
    options = task["options"]
    user, domain, https, version = options["user"], options["domain"], options["https"], options.get("version")
    args = ["--silent", "--user", user]
    args.extend(["--domain", domain] if domain else ["--local"])
    if domain and not https:
        args.append("--http")
    if not fresh:
        args.extend(["--configure", "--if-match", task["revision"]])
    if version:
        args.extend(["--version", version])
    # Reuse the same verified bytes for readback, even if the network goes down during the restart.
    script = fetch_oneclick()
    run(*bash, *args, script=script, error="oneclick" if fresh else "configSave")
    if not fresh:
        saved = json.loads(run(*bash, "--show-config", script=script, capture=True, error="configRead"))
        require(all(saved.get(k) == v for k, v in options.items()), "configSave")


def oneclick():
    # The unit names the release's dsh and the service account; nothing else in it is needed here.
    unit = ONECLICK.read_text()
    match = re.search(r"^Environment=DSH_BIN=(/opt/dsh-web/releases/[0-9a-f]+/node_modules/.bin/dsh)$", unit, re.M)
    user = re.search(r"^User=(root|dsh-web)$", unit, re.M)
    require(unit.startswith("# Managed by dsh-oneclick\n") and match and user, "conflict")
    account = pwd.getpwnam(user[1])
    require(os.geteuid() in (0, account.pw_uid), "access")
    if ROOT and account.pw_uid:
        os.setgroups([])
        os.setgid(account.pw_gid)
        os.setuid(account.pw_uid)
    os.environ.clear()
    os.environ.update(HOME=str(DATA), DSH_HOME=str(DATA / ".dsh"), PATH="/opt/dsh-web/node/bin:/usr/bin:/bin")
    os.chdir(DATA)
    return match[1]


def add_bridge(cli, files):
    require(cli, "unsupported")
    require(shutil.which("pnpm"), "pnpm")
    manifest = json.loads(base64.b64decode(files["package.json"]))
    version = run(cli, "--version", capture=True, error="unsupported")
    require(version in manifest["engines"]["dsh"].split(" || "), "incompatible")
    home = Path(os.environ.get("DSH_HOME", Path.home() / ".dsh"))
    require(home.is_absolute() and (not home.exists() or home.stat().st_uid == os.geteuid()), "access")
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
    run(cli, "plugin", "--profile", "web", "add", out.name, error="bridge")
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
            require(ONECLICK.read_text().startswith("# Managed by dsh-oneclick\n"), "conflict")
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
