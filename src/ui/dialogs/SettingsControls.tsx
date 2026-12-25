import { useId, type ReactNode } from 'react';
import { NexIcon } from '@/ui/icons/NexIcon';
import { ACCENT_SWATCHES } from '@/lib/accent';
import { cableSwatch } from '@/rack/cableLook';
import type { COLOUR_SETTINGS } from '@/rack/cableColors';
import { FAMILIES, familyOf } from '@/model/cableKind';
import { defaultOf, setSetting, useSetting, type SettingKey, type SettingValue } from '@/lib/settings';
import styles from './SettingsDialog.module.css';

/** The settings whose value is of type T, so a control can only be given a fitting one. */
type KeysOf<T> = {
  [K in SettingKey]: SettingValue<K> extends T ? K : never;
}[SettingKey];

/** A few options side by side. Real radios, so arrow keys move between them. */
export function Segmented<K extends KeysOf<string>>({
  setting,
  label,
  options,
}: {
  setting: K;
  label: string;
  options: { value: SettingValue<K>; label: string }[];
}) {
  const name = useId();
  const value = useSetting(setting);
  return (
    <div className={styles.seg} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={String(o.value)} data-on={o.value === value}>
          <input
            type="radio"
            name={name}
            checked={o.value === value}
            onChange={() => setSetting(setting, o.value)}
          />
          {o.label}
        </label>
      ))}
    </div>
  );
}

export function Pick<K extends KeysOf<string>>({
  setting,
  label,
  options,
  disabled,
}: {
  setting: K;
  label: string;
  options: { value: SettingValue<K>; label: string }[];
  disabled?: boolean;
}) {
  const value = useSetting(setting);
  return (
    <select
      className={styles.select}
      aria-label={label}
      value={String(value)}
      disabled={disabled}
      onChange={(e) => setSetting(setting, e.target.value as SettingValue<K>)}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Switch({
  setting,
  label,
  onChange,
}: {
  setting: KeysOf<boolean>;
  label: string;
  /** Replaces the plain "store it", for a switch that does something extra. */
  onChange?: (on: boolean) => void;
}) {
  const on = useSetting(setting);
  return (
    <input
      type="checkbox"
      role="switch"
      className={styles.switch}
      aria-label={label}
      checked={on}
      onChange={(e) => (onChange ?? ((v) => setSetting(setting, v)))(e.target.checked)}
    />
  );
}

export function Slider({
  setting,
  label,
  min,
  max,
  step,
  disabled,
  onSettled,
}: {
  setting: KeysOf<number>;
  label: string;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  /** The user let go: a moment to demonstrate the new value. */
  onSettled?: () => void;
}) {
  const value = useSetting(setting);
  return (
    <span className={styles.slider}>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={`${value}%`}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => setSetting(setting, Number(e.target.value))}
        onPointerUp={onSettled}
        onKeyUp={(e) => e.key.startsWith('Arrow') && onSettled?.()}
      />
      <output>{value}%</output>
    </span>
  );
}

export function AccentPicker() {
  const accent = useSetting('accent');
  const name = useId();
  const custom = !ACCENT_SWATCHES.some((s) => s.value === accent);
  return (
    <div className={styles.swatches} role="radiogroup" aria-label="Accent color">
      {ACCENT_SWATCHES.map((s) => (
        <label key={s.value} title={s.name} style={{ background: s.color }}>
          <input
            type="radio"
            name={name}
            aria-label={s.name}
            checked={accent === s.value}
            onChange={() => setSetting('accent', s.value)}
          />
          {accent === s.value && <NexIcon name="check" size={14} />}
        </label>
      ))}
      <label
        className={styles.customSwatch}
        title="Custom color"
        style={custom ? { background: accent } : undefined}
      >
        <input
          type="color"
          aria-label="Custom color"
          value={custom ? accent : ACCENT_SWATCHES.find((s) => s.value === accent)!.color}
          onChange={(e) => setSetting('accent', e.target.value)}
        />
        <NexIcon name={custom ? 'check' : 'plus'} size={14} />
      </label>
    </div>
  );
}

/** One setting: what it is, what it does, and its control. */
export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <div className={styles.rowText}>
        <div className={styles.rowLabel}>{label}</div>
        {hint && <div className={styles.rowHint}>{hint}</div>}
      </div>
      <div className={styles.rowControl}>{children}</div>
    </div>
  );
}

/** The colour of one kind of new cable, with a piece of it as it is drawn. '' is "by turns". */
export function CableColour({ setting, label }: { setting: keyof typeof COLOUR_SETTINGS; label: string }) {
  const value = useSetting(setting);
  const kind = { cableFibre: 'om4', cableCopper: 'cat6' }[setting as string] ?? setting.slice(5).toLowerCase();
  const family = familyOf(kind);
  const color = value || '#2563eb';
  return (
    <span className={styles.cableColour}>
      <svg viewBox="0 0 34 14" width={51} height={21} aria-hidden="true" dangerouslySetInnerHTML={{ __html: cableSwatch({ family, color, sign: family === 'power' ? 'A' : FAMILIES[family].sign }) }} />
      <input type="color" aria-label={`Colour of ${label}`} value={color} onChange={(e) => setSetting(setting, e.target.value)} />
      <label>
        <input type="checkbox" checked={value === ''} onChange={(e) => setSetting(setting, e.target.checked ? '' : defaultOf(setting) || '#2563eb')} />
        By turns
      </label>
    </span>
  );
}
