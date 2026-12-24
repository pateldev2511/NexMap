import { LinkedText } from '@/ui/LinkedText';
import { NexIcon } from '@/ui/icons/NexIcon';
import styles from './ImportDialog.module.css';

export function WarningLine({ text }: { text: string }) {
  return (
    <div className={styles.messageLine}>
      <NexIcon name="warning" />
      <span><LinkedText text={text} /></span>
    </div>
  );
}
