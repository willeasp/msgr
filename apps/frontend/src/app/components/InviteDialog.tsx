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
import { MacDialog } from './MacDialog';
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
  mutation EmailInvite($code: String!, $email: String!) {
    emailInvite(code: $code, email: $email)
  }
`);

/** Makes a fresh single-use link as it opens. From File → Invite a Friend…. */
export function InviteDialog() {
  const { close } = useModals();
  const [createInvite, { data, error }] = useMutation(CREATE_INVITE);
  useHotkeys('Escape', () => close(), { enableOnFormTags: true });

  useEffect(() => {
    createInvite().catch(() => undefined);
  }, [createInvite]);

  const invite = data?.createInvite;

  return (
    <MacDialog title="Invite a Friend" modal>
      <LinkToSend
        link={
          invite ? `${window.location.origin}/invite/${invite.code}` : undefined
        }
        failed={error !== undefined}
        shareTitle="Join me on Msgr"
        otherWay={invite && <EmailIt code={invite.code} />}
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

/** Has Msgr email the link, in the viewer's name. */
function EmailIt({ code }: { code: string }) {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [send] = useMutation(EMAIL_INVITE);
  const { attempt, busy, error } = useAttempt();

  if (sentTo !== null) {
    return (
      <p role="status" className={styles.sent}>
        Emailed to {sentTo}. If they can’t find it, it may be in their spam.
      </p>
    );
  }
  return (
    <form
      className={styles.form}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const refusal = await attempt(() =>
          send({ variables: { code, email } })
        );
        if (!refusal) setSentTo(email.trim());
      }}
    >
      {error && (
        <div role="alert">
          <AlertBanner>{error.message}</AlertBanner>
        </div>
      )}
      <div className={styles.row}>
        <EmailInput
          label="Or email it to"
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
