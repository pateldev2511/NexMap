import type { Brand } from '@/model/logo';
import { hasPicture } from '@/model/logo';

/** An export's "Logo" switch. Only shown for a project that has one; `leftOut` says why it can't go along. */
export function LogoSwitch({ brand, on, setOn, where, leftOut, label }: {
  brand: Brand;
  on: boolean;
  setOn: (on: boolean) => void;
  /** Where it goes in this export. */
  where: string;
  leftOut?: string | null;
  /** The name in front, where the form has no column for it. */
  label?: string;
}) {
  const what = hasPicture(brand) ? 'Show the project’s logo' : 'Show the organisation’s name';
  return (
    <label style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
      <input type="checkbox" style={{ flex: 'none', width: 'auto', marginTop: 2 }} checked={on && !leftOut} disabled={!!leftOut} onChange={(e) => setOn(e.target.checked)} />
      <span>
        {label && <b>{label}: </b>}
        {what}
        <small style={{ display: 'block', opacity: 0.75 }}>{leftOut ?? where}</small>
      </span>
    </label>
  );
}
