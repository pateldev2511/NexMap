import { COLOUR_BY } from '@/model/colourBy';
import { useColourStore } from './colourStore';

/** Command palette entries for the "Color by" views. */
export function colourCommands() {
  const { by, setBy } = useColourStore.getState();
  return [
    ...COLOUR_BY.map((c) => ({
      id: `colour-${c.key}`,
      label: `Color by ${c.label}`,
      hint: by === c.key ? 'on now' : 'colors devices and links, with a legend',
      group: 'View',
      run: () => setBy(c.key),
    })),
    ...(by ? [{ id: 'colour-off', label: 'Turn colors off', group: 'View', run: () => setBy(null) }] : []),
  ];
}
