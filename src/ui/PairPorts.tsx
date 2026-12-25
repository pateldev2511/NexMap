import { isTransitive, planPassThroughPairs } from '@/rack/cableTrace';
import type { Device } from '@/model/types';
import { useProjectStore } from '@/store/projectStore';

/**
 * Joins the front and the rear of a patch panel's ports, making the rear ones where there are
 * none, so that a cable path runs on through the panel. Only on panels, and gone once done.
 */
export function PairPorts({ device, className }: { device: Device; className?: string }) {
  if (!isTransitive(device.type) || (device.interfaces?.length ?? 0) === 0) return null;
  const plan = planPassThroughPairs(device);
  const n = plan.createRear.length + plan.couple.length;
  if (n === 0) return null;
  return (
    <button
      type="button"
      className={className}
      title="Cable paths then run on through this panel: from the cable at the front to the one behind it"
      onClick={() => {
        const done = useProjectStore.getState().pairPassThrough(device.id);
        const pairs = (done?.created ?? 0) + (done?.coupled ?? 0);
        useProjectStore
          .getState()
          .setFlash(`${device.name}: joined ${pairs} front port${pairs === 1 ? '' : 's'} to the rear. A rear port has an “r” after its number.`);
      }}
    >
      Join front and rear ports ({n})
    </button>
  );
}
