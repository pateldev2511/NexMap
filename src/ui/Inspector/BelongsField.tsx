import { isParked } from '@/model/parked';
import { BELONGS_LABEL, belongs, chosen, roleFor, worksOutAs, type Belongs } from '@/model/topologyRole';
import type { Device } from '@/model/types';
import { useProjectStore } from '@/store/projectStore';

const CHOICES: readonly Belongs[] = ['network', 'rack', 'both'];

/**
 * Where devices belong: on the network diagram, only in their rack, or both. One field for the
 * Inspector and the Rack Designer, for one device or many; each change is one step to undo.
 */
export function BelongsField({ devices, id, className, buttonClass }: { devices: readonly Device[]; id?: string; className?: string; buttonClass?: string }) {
  const { bulkUpdateDevices, editEach, addToDiagram, takeOffDiagram, linksAll } = useProjectStore.getState();
  const first = devices[0];
  if (!first) return null;
  const same = devices.every((d) => chosen(d) === chosen(first));
  const auto = devices.every((d) => worksOutAs(d) === worksOutAs(first)) ? ` (${BELONGS_LABEL[worksOutAs(first)].toLowerCase()})` : '';
  const set = (value: string) => {
    const role = roleFor((value || null) as Belongs | null);
    if (role) bulkUpdateDevices(devices.map((d) => d.id), { topologyRole: role });
    else editEach('device', devices.filter((d) => d.topologyRole !== undefined).map((d) => ({ id: d.id, before: { topologyRole: d.topologyRole }, after: { topologyRole: undefined } })));
    useProjectStore.getState().runValidation();
  };
  const off = devices.filter((d) => isParked(d) && d.rackId);
  const linked = new Set(linksAll().flatMap((l) => [l.sourceId, l.targetId]));
  const on = devices.filter((d) => !isParked(d) && d.rackId && belongs(d) === 'rack' && !linked.has(d.id));
  return (
    <div className={className}>
      <select id={id} aria-label="Belongs" value={same ? (chosen(first) ?? '') : 'mixed'} onChange={(e) => e.target.value !== 'mixed' && set(e.target.value)}>
        {!same && <option value="mixed">They differ</option>}
        <option value="">Worked out{auto}</option>
        {CHOICES.map((c) => (
          <option key={c} value={c}>
            {BELONGS_LABEL[c]}
          </option>
        ))}
      </select>
      {off.length > 0 && (
        <button type="button" className={buttonClass} onClick={() => addToDiagram(off.map((d) => d.id))} title="The same device on both: it stays in its rack">
          Put on the diagram
        </button>
      )}
      {on.length > 0 && (
        <button type="button" className={buttonClass} onClick={() => takeOffDiagram(on.map((d) => d.id))} title="It stays in its rack">
          Take off the diagram
        </button>
      )}
    </div>
  );
}
