import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { setup } from './host.mjs';

// The script exactly as the built plugin sends it to a server, without the task call appended to it.
async function shippedInstaller() {
  const cleanups = [];
  try {
    const { local, connect, sample } = await setup({ after: (cleanup) => cleanups.push(cleanup) });
    const { id } = await connect();
    const received = new Promise((resolve) => {
      sample.install = (input, channel) => {
        channel.exit(1);
        channel.end();
        resolve(input);
      };
    });
    const options = { user: 'dsh-web', domain: 'dsh.example.org', https: true, version: '0.3.0-rc.3' };
    await local.call('manage', { id, intent: { kind: 'installDsh', options } });
    const input = await received;
    return input.slice(0, input.lastIndexOf('\nmain('));
  } finally {
    for (const cleanup of cleanups.reverse()) await cleanup();
  }
}

const source = await shippedInstaller();

function check(script) {
  execFileSync('python3', ['-I', '-B', '-'], {
    input:
      source +
      String.raw`
from unittest.mock import patch, Mock
from contextlib import redirect_stdout

def refused(code, operation):
    output = io.StringIO()
    with redirect_stdout(output):
        try:
            operation()
        except SystemExit as exc:
            raw = output.getvalue().strip()
            assert exc.code == 1, raw
            if raw.startswith("{"):
                parsed = json.loads(raw)
                assert parsed["error"] == code, raw
                return parsed.get("detail")
            assert raw == code, raw
            return None
        else:
            raise AssertionError("expected rejection")

tmp = tempfile.TemporaryDirectory()
HOME = Path(tmp.name)
os.environ.clear()
os.environ["HOME"] = str(HOME)
ONECLICK = HOME / "oneclick.service"
ROOT = False
DATA = HOME / "data"
DATA.mkdir()
sys.platform = "linux"
files = {"package.json": base64.b64encode(b'{"engines":{"dsh":"0.3.0-rc.2 || 0.3.0-rc.3"}}')}
shutil.which = lambda name: "/bin/" + name if name == "pnpm" else None
real_is_dir = Path.is_dir
exists = Path.exists
Path.exists = lambda p: str(p) == "/etc/debian_version" or exists(p)
fixture = b'printf "%s\\n" "$@"\n'
ONECLICK_SHA256 = hashlib.sha256(fixture).hexdigest()

def download(url, timeout, final_url=None):
    assert url == ONECLICK_URL and 0 < timeout < 15
    response = io.BytesIO(fixture)
    response.status = 200
    response.geturl = lambda: final_url or url
    return response

urllib.request.urlopen = Mock(side_effect=download)
options = {"user":"dsh-web","domain":"dsh.example.org","https":True,"version":"0.3.0-rc.3"}
fresh = {"kind":"installDsh","options":options,"files":files}
Path.is_dir = lambda p: str(p) == "/run/systemd/system" or real_is_dir(p)
` +
      script,
  });
}

test('fresh install distinguishes local, HTTPS and plain HTTP domains', () =>
  check(String.raw`
ROOT = True
calls = []
def run(*args, **kwargs):
    if args[0] == "/bin/bash":
        assert args[:3] == ("/bin/bash","-s","--")
        assert kwargs["script"] == fixture
    calls.append(args)
with patch.object(os,"fork",return_value=101), patch.object(os,"waitpid",return_value=(101,0)):
    main(fresh)
    assert calls[0][3:] == ("--silent","--user","dsh-web","--domain","dsh.example.org","--version","0.3.0-rc.3")
    assert calls[1] == ("systemctl","restart","dsh-web")
    assert urllib.request.urlopen.call_count == 1
    options.update(user="root",domain="",https=False,version="0.3.0-rc.2")
    main(fresh)
    assert calls[2][3:] == ("--silent","--user","root","--local","--version","0.3.0-rc.2")
    assert calls[3] == ("systemctl","restart","dsh-web")
    options.update(domain="dsh.example.org")
    main(fresh)
    assert calls[4][3:] == ("--silent","--user","root","--domain","dsh.example.org","--http","--version","0.3.0-rc.2")
`));

test('no bridge install or service start after privilege or oneclick failure, and oneclick stderr is captured safely', () =>
  check(String.raw`
refused("sudo",lambda: main(fresh))
ROOT = True
with patch.object(subprocess, "run", return_value=Mock(returncode=1, stderr=b"")) as command:
    assert refused("oneclick", lambda: main(fresh)) is None
    assert command.call_count == 1
    assert command.call_args.kwargs["input"] == fixture
    assert command.call_args.kwargs["stdout"] == subprocess.DEVNULL
    assert command.call_args.kwargs["stderr"] == subprocess.PIPE
secret_stderr = (
    b"\x1b[31m\xe6\x93\x8d\xe4\xbd\x9c\xe5\xa4\xb1\xe8\xb4\xa5\x1b[0m\n"
    b"login https://dsh.example.org/?token=topsecret123&x=1 Authorization: Bearer bearersecret password=pwsecret\n"
    b"\xe6\x93\x8d\xe4\xbd\x9c\xe6\x9c\xaa\xe5\xae\x8c\xe6\x88\x90\xe3\x80\x82\xe7\xab\xaf\xe5\x8f\xa3 3080 \xe5\xb7\xb2\xe8\xa2\xab\xe5\x8d\xa0\xe7\x94\xa8\xe3\x80\x82\n"
)
with patch.object(subprocess, "run", return_value=Mock(returncode=1, stderr=secret_stderr)):
    detail = refused("oneclick", lambda: main(fresh))
    assert "端口 3080 已被占用" in detail
    assert "topsecret123" not in detail and "bearersecret" not in detail and "pwsecret" not in detail
    assert "\x1b" not in detail
with patch.object(subprocess, "run", return_value=Mock(returncode=1, stderr=("a" * 500).encode())):
    detail = refused("oneclick", lambda: main(fresh))
    assert len(detail) == 300
`));

test('the fresh bridge installer targets the Web profile and drops privileges before writing a package', () =>
  check(String.raw`
ROOT = True
cli = "/opt/dsh-web/releases/abcdef0123456789/node_modules/.bin/dsh"
changes = []
def run(*args, **kwargs):
    if args[0] == "/bin/bash":
        ONECLICK.write_text("# Managed by dsh-oneclick\nUser=dsh-web\nEnvironment=DSH_BIN=" + cli + "\n")
        return
    assert changes == [[], 91, 92]
    if args[1] == "--version":
        return options["version"]
    assert args[:5] == (cli,"plugin","--profile","web","add")
    with tarfile.open(args[5]) as archive:
        assert Path(args[5]).parent == DATA / ".dsh/packages"
        assert archive.getnames() == ["package/package.json"]
        assert archive.extractfile("package/package.json").read() == base64.b64decode(files["package.json"])
    changes.append("added")
with patch.object(os, "fork", return_value=0), patch.object(os,"geteuid",return_value=0), \
     patch.object(pwd,"getpwnam",return_value=Mock(pw_uid=92,pw_gid=91)), \
     patch.object(os,"setgroups",side_effect=changes.append), patch.object(os,"setuid",side_effect=changes.append), \
     patch.object(os,"setgid",side_effect=changes.append), patch("builtins.input",side_effect=AssertionError("no tty")):
    try:
        install(fresh)
    except SystemExit as exc:
        assert exc.code == 0
    assert changes[-1] == "added"
`));

test('existing Web and oneclick profiles use their own CLI without overwriting service configuration', () =>
  check(String.raw`
run = Mock()
shutil.which = lambda name: "/bin/" + name
task = {"kind":"installBridge", "deployment":"cli", "files":files}
main(task)
main(task)
assert run.call_args.args[:5] == ("/bin/dsh", "plugin", "--profile", "web", "add")
assert list((HOME / ".dsh/packages").glob("*.tgz")) == [Path(run.call_args.args[5])]
cli = "/opt/dsh-web/releases/abcdef0123456789/node_modules/.bin/dsh"
original = "# Managed by dsh-oneclick\nUser=root\nEnvironment=DSH_BIN=" + cli + "\n"
ONECLICK.write_text(original)
task["deployment"] = "oneclick"
with patch.object(os, "geteuid", return_value=0), patch.object(pwd, "getpwnam", return_value=Mock(pw_uid=0)):
    main(task)
assert run.call_args.args[:5] == (cli, "plugin", "--profile", "web", "add")
assert Path(run.call_args.args[5]).parent == DATA / ".dsh/packages"
assert ONECLICK.read_text() == original
urllib.request.urlopen.assert_not_called()
ONECLICK.write_text(original.replace(cli, "/tmp/unexpected"))
refused("conflict", lambda: main(task))
`));

test('a root update restarts the oneclick service after adding the build; the service account only adds it', () =>
  check(String.raw`
cli = "/opt/dsh-web/releases/abcdef0123456789/node_modules/.bin/dsh"
ONECLICK.write_text("# Managed by dsh-oneclick\nUser=dsh-web\nEnvironment=DSH_BIN=" + cli + "\n")
task = {"kind":"updateBridge", "deployment":"oneclick", "files":files}
calls = []
def run(*args, **kwargs):
    calls.append(args)
    return "0.3.0-rc.3"
ROOT = True
with patch.object(os, "fork", return_value=101), patch.object(os, "waitpid", return_value=(101, 0)):
    main(task)
assert calls == [("systemctl", "restart", "dsh-web")]
ROOT = False
calls.clear()
with patch.object(os, "geteuid", return_value=92), patch.object(pwd, "getpwnam", return_value=Mock(pw_uid=92)):
    main(task)
assert calls[-1][:5] == (cli, "plugin", "--profile", "web", "add")
assert ("systemctl", "restart", "dsh-web") not in calls
ONECLICK.unlink()
calls.clear()
main({"kind": "startDsh", "deployment": "oneclick"})
assert calls == [("systemctl", "start", "dsh-web")]
`));

test('bridge installation relies on host plugin add for compatibility checks without leaking pnpm output', () =>
  check(String.raw`
shutil.which = lambda name: "/bin/" + name
task = {"kind":"installBridge", "deployment":"cli", "files":files}
with patch.object(subprocess, "run", return_value=Mock(returncode=1, stderr=b"Error: incompatible-version (engines.dsh)", stdout=b"")) as command:
    assert refused("incompatible", lambda: main(task)) is None
assert command.call_args.args[0][:5] == ("/bin/dsh", "plugin", "--profile", "web", "add")
assert list((HOME / ".dsh/packages").glob("*.tgz")) == []
with patch.object(subprocess, "run", return_value=Mock(returncode=1, stderr=b"pnpm ERR_PNPM_PRIVATE /secret/path", stdout=b"")):
    assert refused("bridge", lambda: main(task)) is None
assert list((HOME / ".dsh/packages").glob("*.tgz")) == []
`));

test('oneclick edits configure without --if-match and never install a package or restart separately', () =>
  check(String.raw`
ROOT = True
read = {"kind":"dshConfig"}
change = dict(read,kind="configureDsh",options=dict(user="dsh-web",domain="",https=False))
refused("configRead",lambda: main(read))
ONECLICK.write_text("# Managed by dsh-oneclick\nUser=dsh-web\n")
DSHCTL = HOME / "dshctl"
DSHCTL.write_text("#!/usr/bin/python3 -I\n")
DSHCTL.chmod(0o755)
real_stat = Path.stat
Path.stat = lambda p, *a, **kw: Mock(st_uid=0, st_mode=0o100755) if p == DSHCTL else real_stat(p, *a, **kw)
calls = []
saved = dict(options)
def command(args, **kw):
    assert args[0] == DSHCTL
    calls.append(args[1:])
    if args[1:] == ("--show-config",):
        assert kw["stdout"] == subprocess.PIPE
        return Mock(returncode=0,stdout=json.dumps(saved).encode(),stderr=b"")
    assert args[1:] == ("--silent","--user","dsh-web","--local","--configure")
    return Mock(returncode=0,stderr=b"")
with patch.object(subprocess, "run", side_effect=command):
    out = io.StringIO()
    with redirect_stdout(out):
        main(read)
    assert json.loads(out.getvalue()) == saved
    main(change)
    assert len(calls) == 2
    assert urllib.request.urlopen.call_count == 0
with patch.object(subprocess,"run",return_value=Mock(returncode=1,stderr="操作未完成。端口 80 已被占用。\n".encode())) as run_cli:
    detail = refused("configSave",lambda: main(change))
    assert "端口 80 已被占用" in detail
    assert run_cli.call_count == 1
`));

test('a protocol-only edit passes --http', () =>
  check(String.raw`
ROOT = True
ONECLICK.write_text("# Managed by dsh-oneclick\nUser=dsh-web\n")
DSHCTL = HOME / "dshctl"
DSHCTL.write_text("#!/usr/bin/python3 -I\n")
DSHCTL.chmod(0o755)
real_stat = Path.stat
Path.stat = lambda p, *a, **kw: Mock(st_uid=0, st_mode=0o100755) if p == DSHCTL else real_stat(p, *a, **kw)
change = dict(kind="configureDsh",options=dict(user="dsh-web",domain=options["domain"],https=False))
def run(*args, **kwargs):
    assert args == (DSHCTL,"--silent","--user","dsh-web","--domain",options["domain"],"--http","--configure")
main(change)
`));

test('only verified bytes reach Bash, allowing redirects that pass sha256 verification', () =>
  check(String.raw`
ROOT = True
fresh.update(oneclick="ignored",url="https://example.org",sha256="ignored")
with patch.object(subprocess, "run") as command:
    urllib.request.urlopen.side_effect = OSError("private network diagnostics")
    refused("oneclickDownload", lambda: main(fresh))
    urllib.request.urlopen.side_effect = http.client.IncompleteRead(b"truncated")
    refused("oneclickDownload", lambda: main(fresh))
    urllib.request.urlopen.side_effect = lambda url,timeout: download(url,timeout,"https://example.org")
    assert fetch_oneclick() == fixture
    urllib.request.urlopen.side_effect = download
    fixture += b"# modified"
    refused("oneclickIntegrity", lambda: main(fresh))
    command.assert_not_called()
`));
