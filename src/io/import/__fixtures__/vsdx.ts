/** Builds small .vsdx files in memory, laid out the way Visio writes them. */
import { strToU8, zipSync } from 'fflate';

const NS = 'xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEAD = '<?xml version="1.0" encoding="utf-8"?>\n';

export interface FakeShape {
  id: number;
  master?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  text?: string;
  /** Shape data rows. */
  data?: Record<string, string>;
  /** Raw children for groups. */
  inner?: string;
  /** Unglued line from → to. */
  line?: [number, number, number, number];
}
export interface FakePage {
  name: string;
  shapes: string;
  connects?: string;
  background?: boolean;
  height?: number;
}

const cell = (n: string, v: string | number) => `<Cell N='${n}' V='${v}'/>`;

/** Master ids are handed out in the order names are first used. */
export class FakeVisio {
  private masters: string[] = [];
  private masterId(name: string): number {
    if (!this.masters.includes(name)) this.masters.push(name);
    return this.masters.indexOf(name) + 2;
  }

  shape(s: FakeShape): string {
    const cells = [
      s.x === undefined ? '' : cell('PinX', s.x),
      s.y === undefined ? '' : cell('PinY', s.y),
      s.w === undefined ? '' : cell('Width', s.w),
      s.h === undefined ? '' : cell('Height', s.h),
      ...(s.line ? (['BeginX', 'BeginY', 'EndX', 'EndY'] as const).map((n, i) => cell(n, s.line![i]!)) : []),
    ].join('');
    const rows = Object.entries(s.data ?? {})
      .map(([k, v]) => `<Row N='${k.replace(/\W/g, '')}'>${cell('Value', v)}${cell('Label', k)}</Row>`)
      .join('');
    return (
      `<Shape ID='${s.id}' Type='${s.inner ? 'Group' : 'Shape'}'${s.master ? ` Master='${this.masterId(s.master)}'` : ''}>` +
      cells +
      `<Section N='Geometry' IX='0'><Row T='MoveTo' IX='1'><Cell N='X' V='0'/></Row></Section>` +
      (rows ? `<Section N='Property'>${rows}</Section>` : '') +
      (s.text === undefined ? '' : `<Text><cp IX='0'/>${s.text}\n</Text>`) +
      (s.inner ? `<Shapes>${s.inner}</Shapes>` : '') +
      `</Shape>`
    );
  }

  /** A "Dynamic connector" and the two Connect rows that glue it. */
  wire(id: number, from: number | null, to: number | null, text?: string): { shape: string; connects: string } {
    const row = (end: string, sheet: number | null) =>
      sheet === null ? '' : `<Connect FromSheet='${id}' FromCell='${end}' FromPart='9' ToSheet='${sheet}' ToCell='PinX' ToPart='3'/>`;
    return {
      shape: this.shape({ id, master: 'Dynamic connector', line: [-50, -50, -60, -60], text }),
      connects: row('BeginX', from) + row('EndX', to),
    };
  }

  build(pages: FakePage[], extra: Record<string, Uint8Array> = {}): Uint8Array {
    const rel = (i: number, dir: string) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.microsoft.com/visio/2010/relationships/page" Target="${dir}${i + 1}.xml"/>`;
    const rels = (body: string) =>
      strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`);
    const files: Record<string, Uint8Array> = {
      '[Content_Types].xml': strToU8(`${HEAD}<Types/>`),
      'visio/pages/pages.xml': strToU8(
        `${HEAD}<Pages ${NS}>${pages
          .map(
            (p, i) =>
              `<Page ID='${i}' NameU='Page-${i + 1}' Name='${p.name}'${p.background ? " Background='1'" : ''}><PageSheet>${cell('PageWidth', 11)}${cell('PageHeight', p.height ?? 8.5)}</PageSheet><Rel r:id='rId${i + 1}'/></Page>`,
          )
          .join('')}</Pages>`,
      ),
      'visio/pages/_rels/pages.xml.rels': rels(pages.map((_, i) => rel(i, 'page')).join('')),
      'visio/masters/masters.xml': strToU8(
        `${HEAD}<Masters ${NS}>${this.masters
          .map((m, i) => `<Master ID='${i + 2}' NameU='${m}' Name='${m}'><Rel r:id='rId${i + 1}'/></Master>`)
          .join('')}</Masters>`,
      ),
      'visio/masters/_rels/masters.xml.rels': rels(this.masters.map((_, i) => rel(i, 'master')).join('')),
    };
    pages.forEach((p, i) => {
      files[`visio/pages/page${i + 1}.xml`] = strToU8(
        `${HEAD}<PageContents ${NS}><Shapes>${p.shapes}</Shapes><Connects>${p.connects ?? ''}</Connects></PageContents>`,
      );
    });
    this.masters.forEach((m, i) => {
      const oneD = /connector/i.test(m) ? cell('BeginX', 0) + cell('EndX', 1) : '';
      files[`visio/masters/master${i + 1}.xml`] = strToU8(
        `${HEAD}<MasterContents ${NS}><Shapes><Shape ID='5' Type='Group'>${cell('Width', 0.8)}${cell('Height', 0.6)}${oneD}</Shape></Shapes></MasterContents>`,
      );
    });
    return zipSync({ ...files, ...extra });
  }
}

/** Router — switch — server (all glued), a labelled frame round them, a title and a background page. */
export function officeDrawing(): Uint8Array {
  const v = new FakeVisio();
  const a = v.wire(20, 1, 2, 'Gi0/1');
  const b = v.wire(21, 2, 3);
  const second = v.wire(9, 1, 2);
  return v.build([
    {
      name: 'Head office',
      shapes:
        v.shape({ id: 30, x: 4, y: 4, w: 7, h: 6, text: 'Server room' }) +
        v.shape({ id: 1, master: 'Router', x: 4, y: 6, text: 'edge-rtr1&#x2028;10.0.0.1' }) +
        v.shape({ id: 2, master: 'Workgroup switch', x: 4, y: 4, text: 'core-sw1' }) +
        v.shape({
          id: 3,
          master: 'Web server',
          x: 2,
          y: 2,
          data: { 'Network Name': 'www1', 'IP Address': '10.0.0.80', Manufacturer: 'Dell', 'Serial Number': 'ABC123' },
        }) +
        a.shape +
        b.shape +
        v.shape({ id: 40, x: 9, y: 8, w: 3, h: 0.4, text: 'Drawn by Sam' }) +
        v.shape({ id: 41, x: 9, y: 1, w: 0.4, h: 0.4 }),
      connects: a.connects + b.connects,
    },
    {
      name: 'Branch',
      shapes:
        v.shape({ id: 1, master: 'Firewall', x: 2, y: 6, text: 'br-fw1' }) +
        v.shape({ id: 2, master: 'PC', x: 2, y: 4, text: 'Reception' }) +
        second.shape,
      connects: second.connects,
    },
    { name: 'Frame', background: true, shapes: v.shape({ id: 1, x: 5, y: 1, w: 4, h: 0.5, text: 'Confidential' }) },
  ]);
}
