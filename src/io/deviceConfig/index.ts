/**
 * Starter device configurations from the design: pick a syntax, build the text, name
 * the file. Pure; the dialog adds the clipboard and the downloads.
 */
import type { Device } from '@/model/types';
import { AOS_CX, EOS, generateCli, IOS } from './cli';
import { generateJunos } from './junos';
import { buildDeviceModel, type ConfigContext } from './model';
import { generateNetplan } from './netplan';
import { generateRouterOs } from './routeros';
import { safeFileStem } from './sanitize';
import { defaultSyntax, syntaxInfo, type ConfigSyntax } from './syntax';
import type { ConfigTodo } from './writer';

export { buildConfigContext, type ConfigContext, type ConfigSource } from './model';
export type { ConfigTodo } from './writer';
export { CONFIG_SYNTAXES, defaultSyntax, isConfigurable, syntaxInfo, type ConfigSyntax, type SyntaxChoice } from './syntax';

export interface DeviceConfig {
  text: string;
  todos: ConfigTodo[];
  syntax: ConfigSyntax;
}

/** `chosen` is the user's own pick, which silences the note about guessing. */
export function buildDeviceConfig(ctx: ConfigContext, device: Device, chosen?: ConfigSyntax): DeviceConfig {
  const choice = defaultSyntax(device);
  const syntax = chosen ?? choice.syntax;
  const header = { syntaxLabel: syntaxInfo(syntax).label, caution: chosen ? undefined : choice.reason };
  const m = buildDeviceModel(ctx, device);
  const w =
    syntax === 'cisco-ios' ? generateCli(m, IOS, header)
    : syntax === 'arista-eos' ? generateCli(m, EOS, header)
    : syntax === 'aruba-cx' ? generateCli(m, AOS_CX, header)
    : syntax === 'junos' ? generateJunos(m, header)
    : syntax === 'routeros' ? generateRouterOs(m, header)
    : generateNetplan(m, header);
  return { text: w.toString(), todos: w.todos, syntax };
}

export function configFileName(device: Pick<Device, 'name'>, syntax: ConfigSyntax): string {
  return `${safeFileStem(device.name)}.${syntaxInfo(syntax).ext}`;
}

/** Give each file its own name, ignoring case as most desktops do. */
export function uniqueFileName(name: string, used: Set<string>): string {
  const dot = name.lastIndexOf('.');
  const [stem, ext] = [name.slice(0, dot), name.slice(dot)];
  let out = name;
  for (let n = 2; used.has(out.toLowerCase()); n++) out = `${stem}-${n}${ext}`;
  used.add(out.toLowerCase());
  return out;
}
