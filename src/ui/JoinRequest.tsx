import { useMemo, useState } from 'react';
import { answer } from '@/model/between';
import { linkPorts } from '@/model/portFit';
import { otherPorts, answerFor } from '@/rack/joining';
import { useProjectStore } from '@/store/projectStore';
import { announce } from './announce';
import { JoinWindow } from './JoinWindow';

/** Put a cable or a connection right that is there already: from a finding, or from its own controls. */
export function JoinRequest({ cableId, linkId, onClose }: { cableId?: string; linkId?: string; onClose: () => void }) {
  const rev = useProjectStore((s) => s.rev);
  const s = useProjectStore.getState;
  const [error, setError] = useState<string | null>(null);
  const found = useMemo(() => {
    void rev;
    const deviceOf = (id: string) => s().getDevice(id);
    const cable = cableId ? s().getRackCable(cableId) : undefined;
    if (cable) {
      const is = answerFor(deviceOf, cable.aEnd, cable.bEnd, cable.lengthFt);
      const scene = { deviceOf, devices: s().devicesAll, racks: s().racksAll, cables: s().rackCablesAll() };
      return is.is === 'between' ? { ...is, ways: [...is.ways, ...(is.needed ? otherPorts(scene, cable.aEnd, cable.bEnd) : [])] } : null;
    }
    const link = linkId ? s().getLink(linkId) : undefined;
    const ends = link && linkPorts(deviceOf, link);
    const is = ends && answer(ends[0], ends[1]);
    return is && is.is === 'between' ? is : null;
  }, [rev, cableId, linkId, s]);
  if (!found) return null;
  return (
    <JoinWindow
      found={found}
      error={error}
      onClose={onClose}
      onChoose={(how, remember) => {
        const why = cableId ? s().settleRackCable(cableId, how) : s().settleLink(linkId!, how);
        if (why) return setError(why);
        if (remember) s().rememberJoin(found.case, 'asIs' in how ? 'as-is' : how.way.key);
        announce('asIs' in how ? 'Kept as it is, and marked.' : `${how.way.title}. Undo takes it back.`);
        onClose();
      }}
    />
  );
}
