import { useState, type ReactNode } from 'react';
import Button from '../../sacred/components/Button';
import { useModals } from '../../sacred/components/page/ModalContext';
import { LoadingState } from './LoadingState';
import { DialogButtons } from './MacDialog';
import { Muted } from './Muted';
import styles from './LinkToSend.module.css';

interface LinkToSendProps {
  /** Undefined while it's being made. */
  readonly link: string | undefined;
  readonly failed: boolean;
  /** Offers the phone's own share sheet, where there is one, under this title. */
  readonly shareTitle?: string;
  /** Who to send it to. */
  readonly children: ReactNode;
  /** How long it lasts, and anything else to know, below it. */
  readonly note: ReactNode;
  /** Another way to send it, under the note. */
  readonly otherWay?: ReactNode;
}

/** A dialog's link just made for someone, to copy or share. */
export function LinkToSend({
  link,
  failed,
  shareTitle,
  children,
  note,
  otherWay,
}: LinkToSendProps) {
  const { close } = useModals();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link);
    setCopied(true);
  };
  const canShare =
    shareTitle !== undefined && typeof navigator.share === 'function';
  const share = () => {
    if (!link) return;
    // Closing the sheet without sending is no failure.
    navigator.share({ title: shareTitle, url: link }).catch(() => undefined);
  };

  return (
    <>
      {failed ? (
        <p>Could not make a link. Try again in a moment.</p>
      ) : !link ? (
        <LoadingState label="Making a link" />
      ) : (
        <>
          <p>{children}</p>
          <p className={styles.link}>{link}</p>
          <Muted>{note}</Muted>
          {otherWay}
        </>
      )}
      <DialogButtons>
        {link && (
          <Button theme="SECONDARY" onClick={copy}>
            {copied ? 'Copied' : 'Copy Link'}
          </Button>
        )}
        {link && canShare && (
          <Button theme="SECONDARY" onClick={share}>
            Share…
          </Button>
        )}
        <Button autoFocus onClick={() => close()}>
          Done
        </Button>
      </DialogButtons>
    </>
  );
}
