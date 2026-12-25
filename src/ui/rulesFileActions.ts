/**
 * Save / load a design's rules as a file (see io/rulesFile). Shared by the Rules
 * tab and ⌘K. Saving is a plain download; loading opens the system file picker —
 * nothing leaves the machine either way.
 */
import { unlock } from '@/persistence/passwordPrompt';
import { useProjectStore } from '@/store/projectStore';
import { downloadBlob } from '@/io/export/raster';
import { RULES_EXTENSION, rulesFileName, writeRulesFile } from '@/io/rulesFile';

/** Download this design's declared rules as `<project> rules.nexrules`. */
export function saveRulesFile(): void {
  const st = useProjectStore.getState();
  const n = st.invariantsEnabled.size + st.customRules.length;
  if (n === 0) {
    st.setFlash('Declare a rule first — there’s nothing to save yet.');
    return;
  }
  const name = rulesFileName(st.projectName);
  const text = writeRulesFile(
    { invariants: st.invariantsEnabled, customRules: st.customRules, enforced: st.rulesEnforced },
    st.projectName,
  );
  downloadBlob(new Blob([text], { type: 'application/json' }), name);
  st.setFlash(`Saved ${n} rule${n === 1 ? '' : 's'} to “${name}”. Load it into another design to hold it to the same rules.`);
}

/** Pick a rules file or a .nexmap design and merge its rules into this design. */
export function loadRulesFile(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = `${RULES_EXTENSION},.nexmap,.json,application/json`;
  // In the page until it answers: Safari may drop one that is not, and then nothing happens.
  input.hidden = true;
  document.body.append(input);
  input.oncancel = () => input.remove();
  input.onchange = async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    try {
      const opened = await unlock(await file.text(), file.name);
      if (opened) useProjectStore.getState().importRules(opened.text, file.name);
    } catch (e) {
      useProjectStore.getState().setFlash((e as Error).message);
    }
  };
  input.click();
}
