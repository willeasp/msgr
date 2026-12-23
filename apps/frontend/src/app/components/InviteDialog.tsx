import { useEffect } from 'react';
import { useMutation } from '@apollo/client/react';
import { gql } from '../../lib/__generated__';
import { useModals } from '../../sacred/components/page/ModalContext';
import { useHotkeys } from '../../sacred/modules/hotkeys';
import { LinkToSend } from './LinkToSend';
import { MacDialog } from './MacDialog';

const CREATE_INVITE = gql(`
  mutation CreateInvite {
    createInvite {
      code
      expiresAt
    }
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
