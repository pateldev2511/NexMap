import { NexIcon } from '@/ui/icons/NexIcon';
import styles from './ImportDialog.module.css';

export function WarningLine({ text }: { text: string }) {
  return (
    <div className={styles.messageLine}>
      <NexIcon name="warning" />
      <span>{text}</span>
    </div>
  );
}
