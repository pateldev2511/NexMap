import { describe, expect, it } from 'vitest';
import { createDevice, createInterface } from '@/model/schema';
import { buildConfigContext } from '@/io/deviceConfig/model';
import { buildDeviceConfig } from '@/io/deviceConfig';
import { catalogById, catalogPatch, RACK_CATALOG } from './rackCatalog';
import { catalogPorts } from './catalogPorts';

const ports = (n: number, name = (i: number) => `Gi1/0/${i + 1}`) =>
  Array.from({ length: n }, (_, i) => createInterface(name(i)));

describe('catalogPorts', () => {
  it("gives library ports the model's names and keeps their ids", () => {
    const before = ports(3);
    const after = catalogPorts(before, 'juniper-ex4300-48t')!;
    expect(after.map((p) => p.name)).toEqual(['ge-0/0/0', 'ge-0/0/1', 'ge-0/0/2']);
    expect(after.map((p) => p.id)).toEqual(before.map((p) => p.id));
  });

  it('leaves names someone chose alone, even one of them', () => {
    const p = ports(3);
    p[1]!.name = 'uplink-to-core';
    expect(catalogPorts(p, 'juniper-ex4300-48t')).toBeNull();
  });

  it('switching to another model renames again, and takes its speed along', () => {
    const arista = catalogPorts(ports(2), 'arista-7050sx3-48')!;
    expect(arista[0]).toMatchObject({ name: 'Ethernet1', speed: '25G' });
    expect(catalogPorts(arista, 'cisco-n9336c')![0]).toMatchObject({ name: 'Ethernet1/1', speed: '100G' });
  });

  it('models without a known scheme keep the generic names', () => {
    expect(catalogPorts(ports(2), 'netgear-gs724t')).toBeNull();
    expect(catalogPorts(ports(2), 'constructor')).toBeNull();
  });

  it('applying a model is one reversible patch that includes the ports', () => {
    const d = createDevice('switch', 0, 0, 'L', { interfaces: ports(2) });
    const { before, after } = catalogPatch(d, catalogById('juniper-ex4300-48t')!);
    expect(after.interfaces!.map((p) => p.name)).toEqual(['ge-0/0/0', 'ge-0/0/1']);
    expect(before.interfaces).toBe(d.interfaces);
  });

  /** Ports the generator refused to configure because the platform has no such name. */
  const refused = (id: string, interfaces: ReturnType<typeof ports>) => {
    const m = RACK_CATALOG.find((x) => x.id === id)!;
    const d = createDevice(m.type, 0, 0, 'L', {
      name: 'dev', vendor: m.vendor, model: m.model, interfaces: interfaces.map((p) => ({ ...p, vlan: 10 })),
    });
    const src = { projectName: 'p', devices: [d], links: [], vlans: [], subnets: [], rackCables: [] };
    const ctx = buildConfigContext(src as unknown as Parameters<typeof buildConfigContext>[0]);
    return buildDeviceConfig(ctx, d).todos.filter((t) => /port name is not a/.test(JSON.stringify(t))).length;
  };

  it('every platform NexMap writes configs for accepts the names its models get', () => {
    expect(refused('juniper-ex4300-48t', ports(2))).toBeGreaterThan(0); // what the generic names did
    for (const id of ['arista-7050sx3-48', 'juniper-ex4300-48t', 'juniper-mx204', 'hpe-aruba-6300m', 'mikrotik-ccr2004', 'cisco-isr4331', 'cisco-asr1001x']) {
      expect(refused(id, catalogPorts(ports(2), id)!), id).toBe(0);
    }
  });
});
