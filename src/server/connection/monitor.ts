import type { DshStatus, Resources, Snapshot } from '../../shared';
import { socketName } from './protocol';

// Fixed, read-only shell input: nothing from the server address or the user is interpolated into it.
const sample = String.raw`
export LC_ALL=C
counters() {
  awk '/^cpu / { print "cpu", $2,$3,$4,$5,$6,$7,$8,$9 } /^cpu[0-9]/ {n++} END {if(n)print "cores",n}' /proc/stat
  awk '/:/ && $1!="lo:" {rx+=$2; tx+=$10;n++} END {if(n)printf "net %.0f %.0f\n",rx,tx}' /proc/net/dev
  awk '{print "uptime",$1}' /proc/uptime
}
`;

const inspect = String.raw`
printf 'begin\n'
if [ -r /proc/stat ]; then
  counters
  awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} END {if(t && a!="")print "memory",t,a}' /proc/meminfo
  awk '{print "load",$1,$2,$3}' /proc/loadavg
  df -Pk / | awk 'NR==2 {print "disk",$2,$3,$4}'
fi
if [ -r /etc/os-release ]; then
  awk -F= '/^PRETTY_NAME=/{gsub(/"/,"",$2);print "system",$2;exit}' /etc/os-release
else
  printf 'system %s\n' "$(uname -sr)"
fi
state=absent
deployment=cli
if command -v dsh >/dev/null; then state=missing; fi
if [ -f /etc/systemd/system/dsh-web.service ] || [ -f /etc/dsh-oneclick.json ]; then
  state=missing; deployment=oneclick
elif [ -x /opt/dsh-web/node/bin/node ] && [ ! -f /opt/dsh-web/.oneclick ]; then
  state=missing; deployment=oneclick
fi
for base in "$DSH_HOME" "$HOME/.dsh" /var/lib/dsh-web/.dsh; do
  [ -n "$base" ] || continue
  if [ "$base" = /var/lib/dsh-web/.dsh ] && [ -d /var/lib/dsh-web ] && [ ! -x /var/lib/dsh-web ]; then state=denied; continue; fi
  [ -d "$base" ] || continue
  if [ -d "$base/profiles" ] && [ ! -x "$base/profiles" ]; then state=denied; continue; fi
  if [ ! -x "$base" ]; then state=denied; continue; fi
  for dir in "$base/profiles/web" "$base/profiles/desktop"; do
    [ -d "$dir" ] || continue
    target=cli
    if [ "$base" = /var/lib/dsh-web/.dsh ]; then target=oneclick; fi
    if [ "$dir" = "$base/profiles/desktop" ]; then target=desktop; fi
    if [ ! -x "$dir" ]; then state=denied; continue; fi
    sock="$dir/${socketName}"
    if [ -S "$sock" ]; then
      if [ -w "$sock" ]; then
        deployment=$target
        printf 'socket %s\n' "$sock"
        state=inactive
        break 2
      fi
      state=denied
    elif [ -d "$dir/.dsh-multi-server" ] && [ ! -x "$dir/.dsh-multi-server" ]; then
      state=denied
    elif [ -f "$dir/node_modules/@dsh-awesome/dsh-multi-server/package.json" ]; then
      if [ "$state" != denied ]; then state=inactive; deployment=$target; fi
    elif [ "$state" = absent ] || { [ "$state" = missing ] && [ "$target" != desktop ]; }; then
      state=missing; deployment=$target
    fi
  done
done
printf 'dsh %s\n' "$state"
printf 'deployment %s\n' "$deployment"
`;

export function monitorCommand(first: boolean) {
  const warmup = first ? 'if [ -r /proc/stat ]; then counters; sleep 0.3; fi\n' : '';
  return "sh -s <<'DSH_MONITOR'\n" + sample + warmup + inspect + '\nDSH_MONITOR';
}

type Lines = Map<string, string>;
export interface Counters {
  uptime?: number;
  cpu?: number[];
  net?: number[];
}

function fields(text: string): Lines {
  const result = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const space = line.indexOf(' ');
    if (space > 0) result.set(line.slice(0, space), line.slice(space + 1));
  }
  return result;
}

function numbers(data: Lines, key: string, size: number) {
  const values = data.get(key)?.trim().split(/\s+/).map(Number);
  return values?.length === size && values.every((n) => Number.isFinite(n) && n >= 0) ? values : undefined;
}

function counters(data: Lines): Counters {
  return { uptime: numbers(data, 'uptime', 1)?.[0], cpu: numbers(data, 'cpu', 8), net: numbers(data, 'net', 2) };
}

function capacity(data: Lines, key: 'memory' | 'disk') {
  const values = numbers(data, key, key === 'memory' ? 2 : 3);
  if (!values || !values[0] || values.slice(1).some((n) => n > values[0])) return;
  const [total, second, free] = values;
  const available = free ?? second;
  const used = key === 'memory' ? total - available : second;
  return { total: total * 1024, available: available * 1024, used: used * 1024 };
}

export function parseSample(output: string, previous?: Counters) {
  const start = output.lastIndexOf('begin\n');
  const data = fields(output.slice(start < 0 ? 0 : start + 6));
  const before = start > 0 ? counters(fields(output.slice(0, start))) : undefined;
  const prev = before?.cpu ? before : previous;
  const next = counters(data);
  const resources: Resources = {
    uptime: next.uptime,
    cores: numbers(data, 'cores', 1)?.[0],
    load: numbers(data, 'load', 3)?.join(', '),
    memory: capacity(data, 'memory'),
    disk: capacity(data, 'disk'),
    system: data.get('system')?.slice(0, 100),
  };
  if (prev?.uptime !== undefined && next.uptime !== undefined && next.uptime > prev.uptime) {
    const elapsed = next.uptime - prev.uptime;
    const old = prev.cpu;
    if (old && next.cpu) {
      const delta = next.cpu.map((value, i) => value - old[i]);
      const total = delta.reduce((a, b) => a + b, 0);
      if (total > 0 && delta.every((n) => n >= 0)) resources.cpu = (100 * (total - delta[3] - delta[4])) / total;
    }
    if (prev.net && next.net) {
      const rx = next.net[0] - prev.net[0],
        tx = next.net[1] - prev.net[1];
      if (rx >= 0) resources.download = rx / elapsed;
      if (tx >= 0) resources.upload = tx / elapsed;
    }
  }
  const state = data.get('dsh');
  const dsh: DshStatus =
    state === 'absent' || state === 'missing' || state === 'inactive' || state === 'denied' ? state : 'unknown';
  const mode = data.get('deployment');
  const deployment: Snapshot['deployment'] =
    mode === 'oneclick' || mode === 'cli' || mode === 'desktop' ? mode : undefined;
  return { resources, dsh, next, path: data.get('socket'), deployment };
}
