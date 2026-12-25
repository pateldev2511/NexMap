import type { Designer } from '@/model/projectKind';

/** Keys, what they do, and the one designer they work in when it isn't both. */
export type Shortcut = [keys: string, what: string, only?: Designer];

/** What the shortcuts dialog lists. The guide's shortcut table is made from it too. */
export const SHORTCUTS: { title: string; items: Shortcut[] }[] = [
  {
    title: 'File',
    items: [
      ['Alt/Option + N', 'New project'],
      ['Ctrl/Cmd + O', 'Open .nexmap'],
      ['Ctrl/Cmd + S', 'Save'],
      ['Ctrl/Cmd + E', 'Export'],
      ['Alt/Option + H', 'Version history'],
    ],
  },
  {
    title: 'Edit',
    items: [
      ['Ctrl/Cmd + Z', 'Undo'],
      ['Ctrl/Cmd + Shift + Z', 'Redo'],
      ['Ctrl/Cmd + A', 'Select all', 'network'],
      ['Ctrl/Cmd + D', 'Duplicate selection', 'network'],
      ['Ctrl/Cmd + C / X', 'Copy / cut selection', 'network'],
      ['Ctrl/Cmd + V', 'Paste devices, CSV rows or an image', 'network'],
      ['Double-click text', 'Edit text on canvas', 'network'],
      ['Delete / Backspace', 'Delete selection'],
      ['Ctrl/Cmd + G', 'Group (add Shift to ungroup)', 'network'],
      ['Ctrl/Cmd + ] / [', 'Bring forward / send backward', 'network'],
      ['Arrow keys', 'Move selection by a pixel (add Shift for a grid step)', 'network'],
      ['Arrow up / down', 'Move the selected gear by one U', 'rack'],
      ['Ctrl/Cmd + C / V', 'Copy / paste the picked racks', 'rack'],
      ['Ctrl/Cmd + click', 'Pick several racks by their names (Shift: all between)', 'rack'],
      ['F2', 'Rename the picked room', 'rack'],
    ],
  },
  {
    title: 'Canvas',
    items: [
      ['Ctrl/Cmd + K', 'Command palette'],
      ['Tab', 'Focus next device', 'network'],
      ['Enter / Space', 'Select focused device', 'network'],
      ['V', 'Select tool', 'network'],
      ['Q', 'Lasso select tool', 'network'],
      ['H', 'Pan tool', 'network'],
      ['C', 'Connect tool', 'network'],
      ['C', 'Cable tool', 'rack'],
      ['T', 'Text note tool', 'network'],
      ['R', 'Zone / shape tool', 'network'],
      ['Ctrl/Cmd + F', 'Find device', 'network'],
      ['Ctrl/Cmd + Shift + L', 'Tidy up (keeps your arrangement)', 'network'],
      ['Scroll / two-finger', 'Pan'],
      ['Ctrl/Cmd + Scroll', 'Zoom'],
      ['Space + drag', 'Pan'],
      ['Right / Middle-drag', 'Pan'],
      ['Ctrl/Cmd + 0', 'Fit to screen', 'network'],
      ['2', 'Zoom to selection', 'network'],
      ['Ctrl/Cmd + ,', 'Settings'],
      ['Ctrl/Cmd + +/-', 'Zoom in / out', 'network'],
      ['Alt (hold)', 'Suspend grid snap', 'network'],
      ['Esc', 'Deselect / cancel'],
    ],
  },
];

/** The ones that work in this designer. */
export const shortcutsFor = (designer: Designer) =>
  SHORTCUTS.map((g) => ({ ...g, items: g.items.filter(([, , only]) => !only || only === designer) }));
