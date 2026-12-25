import { flattenTree } from '@/model/location';
import { useProjectStore } from '@/store/projectStore';

/** Pick a place from Locations: the tree, indented, in one list. */
export function PlaceSelect({
  value,
  onChange,
  id,
  label,
  none = 'Not set',
  without,
}: {
  value: string | undefined;
  onChange: (locationId: string | undefined) => void;
  id?: string;
  /** For a screen reader, where no visible label points here. */
  label?: string;
  /** What choosing no place is called. */
  none?: string;
  /** Places that can't be chosen. */
  without?: ReadonlySet<string>;
}) {
  useProjectStore((s) => s.rev);
  const places = useProjectStore.getState().locationsAll();
  const known = value !== undefined && places.some((l) => l.id === value);
  return (
    <select id={id} aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">{none}</option>
      {value !== undefined && !known && <option value={value}>A place that no longer exists</option>}
      {flattenTree(places)
        .filter(({ location }) => !without?.has(location.id))
        .map(({ location, depth }) => (
          <option key={location.id} value={location.id}>
            {'  '.repeat(depth)}
            {location.name || 'Unnamed'} ({location.kind})
          </option>
        ))}
    </select>
  );
}
