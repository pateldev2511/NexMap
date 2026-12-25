import { describe, it, expect, vi } from 'vitest';
import {
  clearStashedDraft,
  describeWork,
  hasMeaningfulWork,
  isRecoverable,
  makeDraft,
  readStashedDraft,
  recoverableDrafts,
  stashDraftSync,
} from './draft';
import {
  createEmptyDocument,
  createDevice,
  createImageObject,
  createRack,
  createShapeObject,
  createTextObject,
} from '@/model/schema';
import { resetPrefsMemoryForTests } from '@/lib/prefs';
import type { NexMapDocument } from '@/model/types';

const NOW = '2026-01-01T00:00:00.000Z';

describe('makeDraft', () => {
  it('captures project id, name, counts', () => {
    const doc = createEmptyDocument(NOW);
    doc.project = { ...doc.project, name: 'My Net' };
    doc.devices = [createDevice('router', 0, 0, doc.layers[0]!.id)];
    const draft = makeDraft(doc, 3, NOW);
    expect(draft.projectId).toBe(doc.project.id);
    expect(draft.name).toBe('My Net');
    expect(draft.generation).toBe(3);
    expect(draft.deviceCount).toBe(1);
  });
});

describe('isRecoverable', () => {
  it('false for null and empty docs', () => {
    expect(isRecoverable(null)).toBe(false);
    const empty = makeDraft(createEmptyDocument(NOW), 1, NOW);
    expect(isRecoverable(empty)).toBe(false);
  });

  it('true once there is content', () => {
    const doc = createEmptyDocument(NOW);
    doc.devices = [createDevice('switch', 0, 0, doc.layers[0]!.id)];
    expect(isRecoverable(makeDraft(doc, 1, NOW))).toBe(true);
  });

  // #20: the launch check used to look at devices and links only.
  it('true for zero-device work: a note, a shape, an image, an empty rack, an IP plan, a rule', () => {
    const layerId = (doc: NexMapDocument) => doc.layers[0]!.id;
    const cases: [string, (doc: NexMapDocument) => void, string][] = [
      ['note', (d) => d.objects.push(createTextObject(0, 0, layerId(d))), '1 note'],
      ['shape', (d) => d.objects.push(createShapeObject(0, 0, 40, 40, layerId(d))), '1 shape'],
      [
        'image',
        (d) => d.objects.push(createImageObject(0, 0, 10, 10, layerId(d), 'data:image/png;base64,AA')),
        '1 image',
      ],
      ['rack', (d) => d.racks.push(createRack('MDF')), '1 rack'],
      ['subnet', (d) => d.subnets.push({ id: 's', cidr: '10.0.0.0/24' }), '1 subnet'],
      ['vlan', (d) => d.vlans.push({ id: 'v', vlanId: 10, name: 'Users' }), '1 VLAN'],
      ['rule', (d) => d.invariants.push('every-device-named'), '1 rule'],
    ];
    for (const [what, add, summary] of cases) {
      const doc = createEmptyDocument(NOW);
      add(doc);
      expect(hasMeaningfulWork(doc), what).toBe(true);
      expect(isRecoverable(makeDraft(doc, 1, NOW)), what).toBe(true);
      expect(describeWork(doc), what).toBe(summary);
    }
  });

  it('a renamed but otherwise blank project is not recoverable work', () => {
    const doc = createEmptyDocument(NOW);
    doc.project = { ...doc.project, name: 'Renamed' };
    expect(isRecoverable(makeDraft(doc, 1, NOW))).toBe(false);
  });

  it('tolerates a draft from an older build that lacks newer collections', () => {
    const doc = createEmptyDocument(NOW) as unknown as Record<string, unknown>;
    delete doc.rackCables;
    delete doc.customRules;
    delete doc.objects;
    expect(hasMeaningfulWork(doc as unknown as NexMapDocument)).toBe(false);
  });
});

describe('recoverableDrafts', () => {
  const work = (id: string, at: string, racks = 1) => {
    const doc = createEmptyDocument(NOW);
    doc.project = { ...doc.project, id };
    for (let i = 0; i < racks; i++) doc.racks.push(createRack('R'));
    return makeDraft(doc, 1, at);
  };

  it('offers every project with work, the newest first, and no blank one', () => {
    const old = work('old', '2026-01-01T00:00:00.000Z');
    const mid = work('mid', '2026-01-02T00:00:00.000Z');
    const blank = work('blank', '2026-01-04T00:00:00.000Z', 0);
    const late = work('late', '2026-01-03T00:00:00.000Z');
    expect(recoverableDrafts([old, blank, late, mid])).toEqual([late, mid, old]);
    expect(recoverableDrafts([blank])).toEqual([]);
  });

  it('takes the newer copy of a project from either list, also when that one is empty', () => {
    const stored = work('p', '2026-01-01T00:00:00.000Z');
    const stash = work('p', '2026-01-02T00:00:00.000Z', 2);
    expect(recoverableDrafts([stored], [stash])).toEqual([stash]);
    expect(recoverableDrafts([stash], [stored])).toEqual([stash]);
    const emptied = work('p', '2026-01-03T00:00:00.000Z', 0);
    expect(recoverableDrafts([stored], [emptied])).toEqual([]);
  });

  it('survives a record without a time', () => {
    const odd = { ...work('odd', ''), updatedAt: undefined } as never;
    const good = work('good', NOW);
    expect(recoverableDrafts([odd, good])).toEqual([good, odd]);
  });
});

describe('unload stash', () => {
  it('round-trips a draft through the synchronous stash', () => {
    const doc = createEmptyDocument(NOW);
    doc.project = { ...doc.project, name: 'Last edit' };
    const draft = makeDraft(doc, 1, NOW);
    expect(stashDraftSync(draft)).toBe(true);
    expect(readStashedDraft(draft.projectId)?.name).toBe('Last edit');
    clearStashedDraft(draft.projectId);
    expect(readStashedDraft(draft.projectId)).toBeNull();
  });

  it('two tabs that close at once do not overwrite each other', () => {
    const [a, b] = [createEmptyDocument(NOW), createEmptyDocument(NOW)].map((d) => makeDraft(d, 1, NOW)) as [
      ReturnType<typeof makeDraft>,
      ReturnType<typeof makeDraft>,
    ];
    stashDraftSync(a);
    stashDraftSync(b);
    expect(readStashedDraft(a.projectId)).toEqual(a);
    expect(readStashedDraft(b.projectId)).toEqual(b);
    clearStashedDraft(a.projectId);
    expect(readStashedDraft(b.projectId)).toEqual(b);
  });

  it('reads and clears the single entry that versions up to 0.7 left', () => {
    const old = makeDraft(createEmptyDocument(NOW), 1, NOW);
    localStorage.setItem('nexmap.pendingDraft', JSON.stringify(old));
    expect(readStashedDraft(old.projectId)).toEqual(old);
    clearStashedDraft(old.projectId);
    expect(localStorage.getItem('nexmap.pendingDraft')).toBeNull();
  });

  it('reports failure when storage refuses the write', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    try {
      expect(stashDraftSync(makeDraft(createEmptyDocument(NOW), 1, NOW))).toBe(false);
    } finally {
      spy.mockRestore();
      resetPrefsMemoryForTests();
    }
  });
});
