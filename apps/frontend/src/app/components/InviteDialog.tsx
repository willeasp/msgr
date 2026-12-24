import { useEffect, useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { gql } from '../../lib/__generated__';
import AlertBanner from '../../sacred/components/AlertBanner';
import Button from '../../sacred/components/Button';
import { useModals } from '../../sacred/components/page/ModalContext';
import { useHotkeys } from '../../sacred/modules/hotkeys';
import { useAttempt } from '../hooks/use-attempt';
import { EmailInput } from './EmailInput';
import { LinkToSend } from './LinkToSend';
import { DialogButtons, MacDialog } from './MacDialog';
import { Muted } from './Muted';
import styles from './InviteDialog.module.css';

const CREATE_INVITE = gql(`
  mutation CreateInvite {
    createInvite {
      code
      expiresAt
    }
  }
`);

const EMAIL_INVITE = gql(`
  mutation EmailInvite($email: String!) {
    emailInvite(email: $email)
  }
`);

/**
 * Makes a fresh single-use link as it opens, or has Msgr email someone one of
 * their own. From File → Invite a Friend….
 */
export function InviteDialog() {
  const { close } = useModals();
  const [createInvite, { data, error }] = useMutation(CREATE_INVITE);
  const [emailedTo, setEmailedTo] = useState<string | null>(null);
  useHotkeys('Escape', () => close(), { enableOnFormTags: true });

  useEffect(() => {
    createInvite().catch(() => undefined);
  }, [createInvite]);

  const invite = data?.createInvite;

  if (emailedTo !== null) {
    return (
      <MacDialog title="Invite a Friend" modal>
        <p>Emailed an invite to {emailedTo}. Nobody else can join with it.</p>
        <Muted>If they can’t find it, it may be in their spam.</Muted>
        <DialogButtons>
          <Button autoFocus onClick={() => close()}>
            Done
          </Button>
        </DialogButtons>
      </MacDialog>
    );
  }
  return (
    <MacDialog title="Invite a Friend" modal>
      <LinkToSend
        link={
          invite ? `${window.location.origin}/invite/${invite.code}` : undefined
        }
        failed={error !== undefined}
        shareTitle="Join me on Msgr"
        otherWay={<EmailOne onSent={setEmailedTo} />}
        note={
          invite && (
            <>
              It expires on{' '}
              {new Date(invite.expiresAt).toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
              })}
              .
            </>
          )
        }
      >
        Send this link to one person. It works once.
      </LinkToSend>
    </MacDialog>
  );
}

/** Has Msgr email an invite, in the viewer's name, that lets in that email alone. */
function EmailOne({ onSent }: { onSent: (email: string) => void }) {
  const [email, setEmail] = useState('');
  const [send] = useMutation(EMAIL_INVITE, {
    onCompleted: ({ emailInvite }) => onSent(emailInvite),
  });
  const { attempt, busy, error } = useAttempt();

  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        void attempt(() => send({ variables: { email } }));
      }}
    >
      {error && (
        <div role="alert">
          <AlertBanner>{error.message}</AlertBanner>
        </div>
      )}
      <div className={styles.row}>
        <EmailInput
          label="Or email one to"
          someoneElses
          value={email}
          onChange={setEmail}
        />
        <Button type="submit" theme="SECONDARY" isDisabled={busy}>
          Send
        </Button>
      </div>
    </form>
  );
}
