import { GUIDED_EXAMPLE } from '@/model/templates';
import { useProjectStore } from '@/store/projectStore';
import { requestDialog } from '@/ui/appEvents';
import { useGuided } from '@/ui/guided';
import { NexIcon } from '@/ui/icons/NexIcon';
import styles from './GuidedSteps.module.css';

/** What to do next in the guided example, above the panel it is done in, and the verdict at the end. */
export function GuidedSteps({ onPlan }: { onPlan: boolean }) {
  const mine = useGuided((s) => s.doc);
  const finish = useGuided((s) => s.finish);
  const open = useProjectStore((s) => s.docIdentity);
  const issues = useProjectStore((s) => s.issues);
  if (mine !== open) return null;
  const wrong = issues.some((i) => i.code.startsWith('subnet-'));
  const done = issues.length === 0;
  return (
    <div className={`${styles.steps} ${done ? styles.done : ''}`} role="status">
      <NexIcon name={done ? 'check' : 'help'} />
      <span>
        {done ? (
          <>
            <b>Fixed.</b> The check finds nothing any more. It runs like this while you draw, in every project.
          </>
        ) : !wrong ? (
          <>
            <b>The gateway is right now.</b> The check found something else: it is under Validation.
          </>
        ) : onPlan ? (
          <>
            <b>Step 2 of 2.</b> Type {GUIDED_EXAMPLE.fixedGateway}, the address of the router, as the gateway of {GUIDED_EXAMPLE.name}.
          </>
        ) : (
          <>
            <b>Step 1 of 2.</b> One thing is wrong here: the way out of the office is an address in another network, so nobody gets out.
            Press the finding below to open the field.
          </>
        )}
      </span>
      {done && (
        <button type="button" onClick={() => requestDialog({ dialog: 'new' })}>
          Start my own project
        </button>
      )}
      <button type="button" className={styles.close} aria-label="Close these steps" title="Close these steps" onClick={finish}>
        <NexIcon name="close" size={13} />
      </button>
    </div>
  );
}
