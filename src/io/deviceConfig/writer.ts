/** Builds a config line by line, and keeps the TODOs so the dialog can list them. */
import type { DeviceConfigModel, ConfigPort } from './model';
import { oneLine, safePortName, safeText, safeVlanName } from './sanitize';

export interface ConfigTodo {
  text: string;
  /** Ports the same TODO applies to. */
  where: string[];
}

export class ConfigWriter {
  readonly lines: string[] = [];
  private readonly todoMap = new Map<string, ConfigTodo>();
  /** While set, commands are written as comments: there, but not run. */
  private muted = false;

  constructor(private readonly mark: '!' | '#') {}

  get todos(): ConfigTodo[] {
    return [...this.todoMap.values()];
  }

  /** A command. Nested text keeps its indent. */
  line(text: string): void {
    this.lines.push(oneLine(this.muted ? `${this.mark}   ${text}` : text));
  }

  comment(text: string, indent = ''): void {
    this.lines.push(oneLine(`${indent}${this.mark} ${text}`).trimEnd());
  }

  gap(): void {
    const last = this.lines[this.lines.length - 1];
    if (last !== undefined && last !== '' && last !== this.mark) this.lines.push(this.mark === '!' ? '!' : '');
  }

  /** `where` names the port in the dialog's list; the comment sits next to it already. */
  todo(text: string, where?: string, indent = ''): void {
    this.comment(`TODO: ${text}`, indent);
    this.remember(text, where);
  }

  remember(text: string, where?: string): void {
    const found = this.todoMap.get(text);
    if (!found) this.todoMap.set(text, { text, where: where ? [where] : [] });
    else if (where && !found.where.includes(where)) found.where.push(where);
  }

  /** Write a block, commented out unless `live`. */
  block(live: boolean, body: () => void): void {
    const before = this.muted;
    this.muted = before || !live;
    body();
    this.muted = before;
  }

  toString(): string {
    return this.lines.join('\n').replace(/\n+$/, '') + '\n';
  }
}

export interface HeaderInfo {
  syntaxLabel: string;
  /** Set when this syntax is a stand-in, with the reason. */
  caution?: string;
}

export function writeHeader(w: ConfigWriter, m: DeviceConfigModel, info: HeaderInfo): void {
  const d = m.device;
  const project = safeText(m.projectName, 80);
  const hardware = safeText([d.vendor, d.model].filter((x) => typeof x === 'string').join(' '), 80);
  w.comment(`${safeText(d.name, 80) || 'Unnamed device'}${project ? ` (${project})` : ''}`);
  w.comment(`${info.syntaxLabel}${hardware ? ` for ${hardware}` : ''}`);
  w.comment('');
  w.comment('Starting point made by NexMap from the network diagram. Review it before use.');
  w.comment('It holds only what the diagram records. TODO marks what is missing.');
  w.comment('Not included: logins, SNMP, access rules, spanning tree, routing protocols.');
  if (info.caution) w.todo(info.caution);
  w.gap();
}

/** Names a port in the TODO list. */
export function portLabel(p: ConfigPort): string {
  return safeText(p.name, 40) || (p.vlanId !== undefined ? `VLAN ${p.vlanId}` : 'an unnamed port');
}

/**
 * Turns port names into the syntax's own, each used once. A name the platform wouldn't
 * accept, or one already configured, comes back `live: false`: its block is written as
 * comments, because a rejected "interface" line would leave the lines after it applying
 * to whatever was open before.
 */
export class PortNames {
  private readonly used = new Set<string>();

  constructor(
    private readonly w: ConfigWriter,
    private readonly accepts: (name: string) => boolean,
    private readonly platform: string,
  ) {}

  claim(p: ConfigPort, raw: string = p.name): { name: string; live: boolean } {
    const name = safePortName(raw);
    const where = portLabel(p);
    if (!this.accepts(name)) {
      this.w.todo(`the port name is not a ${this.platform} port, so its lines are commented out`, where);
      return { name: name || 'PORT-NAME', live: false };
    }
    const key = name.toLowerCase();
    if (this.used.has(key)) {
      this.w.todo('another port has the same name, so its lines are commented out', where);
      return { name, live: false };
    }
    this.used.add(key);
    return { name, live: true };
  }
}

export function writeIssues(w: ConfigWriter, p: ConfigPort, showL2: boolean, indent = ''): void {
  for (const i of p.issues) if (showL2 || !i.l2) w.todo(i.text, portLabel(p), indent);
}

/** The ports nobody has used yet: named once, never configured. */
export function writeUnused(w: ConfigWriter, m: DeviceConfigModel): void {
  const n = m.unusedPorts.length;
  if (n === 0) return;
  const shown = m.unusedPorts.slice(0, 6).join(', ');
  w.gap();
  w.comment(
    `Left out: ${n} port${n === 1 ? '' : 's'} with no link, VLAN or address in the diagram (${shown}${n > 6 ? ', ...' : ''})`,
  );
}

/** Ports that sub-interfaces hang off, by lower-case token: they route, whatever their link says. */
export function parentPorts(m: DeviceConfigModel): ReadonlySet<string> {
  return new Set(m.ports.flatMap((p) => (p.role === 'sub' ? [safePortName(p.parent).toLowerCase()] : [])));
}

/** VLAN id → a safe name, unique on the device and never one the platform reserves. */
export function vlanNames(m: DeviceConfigModel, reserved: readonly string[], fallback: (id: number) => string): Map<number, string> {
  const used = new Set(reserved);
  const out = new Map<number, string>();
  for (const v of m.vlans) {
    let name = safeVlanName(v.name) || fallback(v.id);
    if (!name) continue;
    if (/^\d/.test(name)) name = `v${name}`.slice(0, 32);
    if (used.has(name.toLowerCase())) name = `${name.slice(0, 27)}-${v.id}`;
    used.add(name.toLowerCase());
    out.set(v.id, name);
  }
  return out;
}
