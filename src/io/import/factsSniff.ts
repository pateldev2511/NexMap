/**
 * What device-describing CLI output looks like (as opposed to neighbour tables, see
 * showCommands). Kept apart from the parser so the canvas paste handler, which is in
 * the main bundle, can recognise it without loading the parser.
 *
 * Column headers never contain a tab: a spreadsheet's "VLAN<tab>Name<tab>Status" is a
 * CSV paste, not a switch.
 */
export const STATUS_HEADER = /^ *port +name +status +vlan\b/i;
export const VLAN_HEADER = /^ *vlan +name +status\b/i;
export const IP_BRIEF_HEADER = /^ *interface +ip[- ]address\b/i;
export const MAC_HEADER = /^ *vlan +mac address +type\b/i;
export const INVENTORY_LINE = /^ *name: *"[^"]*", *descr:/i;
export const VERSION_LINE =
  /^ *(?:cisco (?:ios|nexus)|arista \S*\d|model number *:|system serial number *:|processor board id |hardware version: )/i;
export const CONFIG_IFACE = /^ *int(?:erface)? +(?:range +)?[a-z-]+ ?\d[^:]*$/i;
export const CONFIG_LINE =
  /^ *(?:hostname +\S+|switchport (?:access vlan|mode) .+|building configuration\.\.\.|current configuration *:.*)$/i;

const MARKERS = [
  STATUS_HEADER,
  VLAN_HEADER,
  IP_BRIEF_HEADER,
  MAC_HEADER,
  INVENTORY_LINE,
  /^ *(?:model number *:|system serial number *:|processor board id )/i,
  CONFIG_IFACE,
  /^ *(?:switchport (?:access vlan|mode) .+|building configuration\.\.\.)$/i,
];

/** Cheap check on the first part of `text`: is there device output worth previewing? */
export function looksLikeDeviceFacts(text: string): boolean {
  const lines = text.slice(0, 400_000).split(/\r\n|\r|\n/, 8_000);
  return lines.some((l) => {
    const line = l.length > 300 ? l.slice(0, 300) : l;
    // A prompt may sit in front of a typed command: "sw1(config)#interface Gi1/0/1".
    const at = line.indexOf('#');
    return MARKERS.some((re) => re.test(line) || (at > 0 && at < 80 && re.test(line.slice(at + 1))));
  });
}
