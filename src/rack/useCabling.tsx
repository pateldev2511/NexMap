/**
 * Hands-on cabling, shared by the single-rack editor and the row view.
 *
 * The canvases own pointers and viewports; this owns what a cable in the hand MEANS:
 * where it came from, what it will snap to, and what letting go does. Gestures:
 *   - pull from a free jack     → new cable
 *   - pull from a taken jack    → that plug comes out; drop it on another jack to move it,
 *                                 or in open space to unplug
 *   - tap a jack (or, with the Cable tool, anywhere on a device), then tap another
 * All geometry is in the host SVG's user space.
 */
import { useMemo, useRef, useState } from 'react';
import type { Device, RackCable } from '@/model/types';
import { LiveCable, PlugFlash, type CableState } from '@/fx/LiveCable';
import { playFx } from '@/fx/fx';
import { cablePath, type CablePoint } from './cablePath';
import { portCenter, type PortTarget } from './portHit';
import {
  AIM_SCALE,
  SNAP_REACH_PX,
  betweenCheck,
  deviceBoxAt,
  fitCheck,
  portKey,
  powerPortKeys,
  resolveGrip,
  snapPort,
  usedPorts,
  type CableGrip,
  type DeviceBox,
  type PortSnap,
} from './portSnap';
import { PortDots } from './PortDots';
import { releaseCable, type CablingHost } from './cablingHost';
import { openLegs } from './joining';

export type { CableGrip, CablingHost };

interface Held {
  grip: CableGrip;
  at: { x: number; y: number };
  snap: PortSnap | null;
}

const without = (used: Map<string, string>, open: ReadonlySet<string>) => {
  for (const k of open) used.delete(k);
  return used;
};

export function useCabling({
  ports,
  boxes,
  devices,
  cables,
  scaleRef,
  host,
}: {
  ports: PortTarget[];
  boxes: DeviceBox[];
  devices: Device[];
  cables: RackCable[];
  scaleRef: { readonly current: { scale: number } };
  host?: CablingHost;
}) {
  const [held, setHeldState] = useState<Held | null>(null);
  const heldRef = useRef<Held | null>(null);
  /** A tapped source waiting for its second tap; the cable follows the pointer meanwhile. */
  const [armed, setArmedState] = useState<CableGrip | null>(null);
  const armedRef = useRef<CableGrip | null>(null);

  const setHeld = (h: Held | null) => {
    heldRef.current = h;
    setHeldState(h);
  };
  const setArmed = (g: CableGrip | null) => {
    armedRef.current = g;
    setArmedState(g);
  };

  const power = useMemo(() => powerPortKeys(devices), [devices]);
  const misfit = useMemo(() => fitCheck(devices), [devices]);
  const between = useMemo(() => betweenCheck(devices), [devices]);
  /** Ports whose breakout cable has a leg left: taken, and still open for a small plug. */
  const legs = useMemo(() => openLegs(cables, (id) => devices.find((d) => d.id === id)), [cables, devices]);
  const usedAll = useMemo(() => usedPorts(cables), [cables]);
  const heldCableId = held?.grip.replug?.cableId;
  const used = useMemo(
    () => (heldCableId ? usedPorts(cables, heldCableId) : usedAll),
    [cables, heldCableId, usedAll],
  );
  const heldFrom = (held?.grip ?? armed)?.source;
  const misfits = useMemo(
    () => (heldFrom ? ports.filter((p) => portKey(p) !== portKey(heldFrom) && misfit(heldFrom, p)) : []),
    [heldFrom, ports, misfit],
  );
  const byKey = useMemo(() => new Map(ports.map((p) => [portKey(p), p])), [ports]);

  const nameOf = (p: PortTarget) => {
    const d = devices.find((x) => x.id === p.deviceId);
    const i = d?.interfaces?.find((x) => x.id === p.ifaceId);
    return `${d?.name ?? 'Device'} · ${i?.name ?? 'port'}`;
  };

  /** Resolve against the cables as they'd be with the held one out. */
  const snapAt = (grip: CableGrip, x: number, y: number): PortSnap | null =>
    snapPort(
      { ports, boxes, power, misfit, between, used: without(usedPorts(cables, grip.replug?.cableId), legs) },
      grip.source,
      x,
      y,
      SNAP_REACH_PX / (scaleRef.current.scale || 1),
      aimable(),
    );
  const aimable = () => !host?.tool || scaleRef.current.scale >= AIM_SCALE;

  const gripAt = (x: number, y: number, jacksHittable: boolean): CableGrip | null => {
    if (!host) return null;
    const grip = resolveGrip(
      { ports, boxes, power, misfit, used: usedAll, cables },
      { jacksHittable, tool: host.tool, aimable: aimable(), x, y },
    );
    const on = !grip && host.tool ? deviceBoxAt(boxes, x, y) : null;
    // A cable is there to be picked, whatever it lies over.
    if (on && !ports.some((p) => p.deviceId === on.id)) host.noPort(on.id);
    return grip;
  };

  const track = (grip: CableGrip, x: number, y: number) => {
    const snap = snapAt(grip, x, y);
    const before = heldRef.current?.snap;
    if (snap?.free && (!before || portKey(before.port) !== portKey(snap.port))) playFx('snap');
    setHeld({ grip, at: { x, y }, snap });
  };

  const letGo = () => {
    setHeld(null);
    setArmed(null);
  };

  const finish = (grip: CableGrip, x: number, y: number) => {
    const snap = snapAt(grip, x, y);
    letGo();
    if (host) releaseCable(host, grip, snap, deviceBoxAt(boxes, x, y)?.id ?? null, nameOf);
  };

  const overlay = (scale: number, allDots: boolean) => {
    const unit = 1 / (scale || 1);
    const grip = held?.grip ?? armed;
    const out: React.ReactNode[] = [];
    if (grip) {
      const at = held?.at ?? portCenter(grip.source);
      const snap = held?.snap ?? null;
      const overId = snap?.port.deviceId ?? deviceBoxAt(boxes, at.x, at.y)?.id;
      const dots = allDots ? ports : ports.filter((p) => p.deviceId === overId);
      const state: CableState = snap
        ? snap.free
          ? 'ready'
          : 'blocked'
        : grip.replug && !deviceBoxAt(boxes, at.x, at.y)
          ? 'unplug'
          : 'loose';
      out.push(
        <PortDots key="dots" ports={dots} used={used} misfits={misfits} />,
        <LiveCable
          key="live"
          testId="cable-drag"
          from={portCenter(grip.source)}
          to={snap ? portCenter(snap.port) : at}
          state={state}
          color={grip.replug?.color ?? host?.nextColor ?? '#2563eb'}
          unit={unit}
          label={
            state === 'unplug'
              ? 'Release to unplug'
              : snap
                ? snap.free
                  ? `${nameOf(snap.port)}${between(grip.source, snap.port) ? ' · needs something in between' : ''}`
                  : snap.why
                    ? `Does not fit · ${nameOf(snap.port)}`
                    : `${nameOf(snap.port)} · taken`
                : null
          }
        />,
      );
    }
    if (host?.flash) {
      for (const id of host.flash.ids) {
        const i = cables.findIndex((c) => c.id === id);
        const c = cables[i];
        const a = c && byKey.get(portKey(c.aEnd));
        const b = c && byKey.get(portKey(c.bEnd));
        if (!c || !a || !b) continue;
        const pa: CablePoint = portCenter(a);
        const pb: CablePoint = portCenter(b);
        const da = devices.find((d) => d.id === a.deviceId);
        const db = devices.find((d) => d.id === b.deviceId);
        out.push(
          <PlugFlash
            key={`flash-${host.flash.tick}-${id}`}
            d={cablePath(pa, pb, i, da?.rackId !== db?.rackId).d}
            a={pa}
            b={pb}
            color={c.color}
            unit={unit}
            rings={host.flash.ids.length <= 6}
          />,
        );
      }
    }
    return out;
  };

  return {
    armed,
    armedRef,
    /** Cable whose plug is in hand — the scene hides it while it's being moved. */
    heldCableId: heldCableId ?? null,
    gripAt,
    pick: (grip: CableGrip) => playFx(grip.replug ? 'unplug' : 'pick'),
    track,
    finish,
    arm: setArmed,
    letGo,
    overlay,
  };
}
