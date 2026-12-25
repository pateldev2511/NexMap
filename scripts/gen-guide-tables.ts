/**
 * Writes the guide's reference tables (devices, rack gear, models, examples, spreadsheet
 * columns, label stock, shortcuts) from the lists in src into docs/guide:
 *
 *   npm run docs:tables
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { guideTables, putTable } from '../src/docs/guideTables';

for (const t of guideTables()) {
  const path = `docs/guide/${t.page}`;
  const before = readFileSync(path, 'utf8');
  const after = putTable(before, t.heading, t.markdown);
  if (after !== before) {
    writeFileSync(path, after);
    console.log(`${path}: ${t.heading}`);
  }
}
