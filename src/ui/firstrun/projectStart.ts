/** Where a new project starts, as picked in the New window or on the launch screen. */
import { buildTemplate } from '@/model/templates';
import type { Designer } from '@/model/projectKind';
import type { NexMapDocument } from '@/model/types';
import { buildRackProject } from '@/rack/rackProject';
import { templateById } from '@/rack/rackTemplates';
import { DEFAULT_RACK_PRESET, rackPresetById } from '@/rack/rackTypes';

export type ProjectKind = Designer | 'both';

export type ProjectStart =
  /** A key of TEMPLATES. */
  | { what: 'network'; template: string }
  /** An id of RACK_TEMPLATES, or of RACK_PRESETS for one empty rack. */
  | { what: 'rack' | 'both'; template?: string; size?: string };

/** The project, and the designer it opens in. */
export function buildStart(start: ProjectStart, now: string): { doc: NexMapDocument; designer: Designer } {
  if (start.what === 'network') return { doc: buildTemplate(start.template, now), designer: 'network' };
  const template = start.template ? templateById(start.template) : undefined;
  const from = template ? { template } : { size: rackPresetById(start.size) ?? DEFAULT_RACK_PRESET };
  const both = start.what === 'both';
  return { doc: buildRackProject(from, now, { diagram: both }), designer: both ? 'network' : 'rack' };
}
