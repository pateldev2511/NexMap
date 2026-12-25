import { cardOptions } from '@/lib/settings';
import type { Device } from '@/model/types';
import { levelInfo } from '@/model/sites';
import { useProjectStore } from '@/store/projectStore';
import type { SiteTidyOptions } from '@/store/siteTidy';
import { announce } from '@/ui/announce';
import { nameCardBox } from './nameCard';
import { placeDevice } from './sprites';

/** A device as drawn: its artwork and the name above it. */
function covers(d: Device) {
  const cx = d.x + d.width / 2;
  const { box } = placeDevice(d, 'hero', cx, d.y + d.height / 2);
  const name = nameCardBox(d, box, cx, cardOptions());
  const x = Math.min(box.x, name.x);
  return {
    x,
    y: name.y,
    width: Math.max(box.x + box.w, name.x + name.w) - x,
    height: box.y + box.h - name.y,
  };
}

/** The Tidy up command, wherever it is run from, and a word on what it did. */
export function tidyDiagram(): void {
  const st = useProjectStore.getState();
  if (st.flowMode || st.readOnly) return;
  const moved = st.tidyUp(covers);
  if (moved) st.runValidation();
  const said = moved
    ? `Straightened ${moved} ${moved === 1 ? 'device' : 'devices'}. Undo puts ${moved === 1 ? 'it' : 'them'} back.`
    : 'Already tidy. Nothing was moved.';
  st.setFlash(said);
  announce(said);
}

/** The same by site: the devices of each together, and a word on what that did. */
export function tidySites(opts: SiteTidyOptions): void {
  const st = useProjectStore.getState();
  if (st.flowMode || st.readOnly) return;
  const done = st.tidyBySite(opts, covers);
  const info = levelInfo(opts.level);
  const sites = done && `${done.sites} ${(done.sites === 1 ? info.one : info.many).toLowerCase()}`;
  const said = !done
    ? `No device on the diagram has a ${info.one.toLowerCase()} yet, so there is nothing to put together.`
    : [
        done.moved === 0 ? `${sites} already stand together. No device was moved.` : `Put ${sites} in order. Undo puts everything back.`,
        done.locked > 0 && `${done.locked} locked ${done.locked === 1 ? 'device' : 'devices'} stayed in place.`,
        done.straight > 0 && `${done.straight} ${done.straight === 1 ? 'link between them runs' : 'links between them run'} straight: there was no way round.`,
      ]
        .filter(Boolean)
        .join(' ');
  st.setFlash(said);
  announce(said);
}
