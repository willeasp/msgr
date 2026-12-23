import { useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { gql } from '../../lib/__generated__';
import Button from '../../sacred/components/Button';
import { useModals } from '../../sacred/components/page/ModalContext';
import { useHotkeys } from '../../sacred/modules/hotkeys';
import { LinkToSend } from './LinkToSend';
import { DialogButtons, MacDialog } from './MacDialog';
import { PeopleSearch, type Person } from './PeopleSearch';
import { PixelText } from './PixelText';

const CREATE_PASSWORD_RESET = gql(`
  mutation CreatePasswordReset($userId: ID!) {
    createPasswordReset(userId: $userId) {
      code
      expiresAt
    }
  }
`);

/**
 * Makes a link for someone who forgot their password to choose a new one.
 * From Special → Reset a Password…, which only admins have.
 */
export function ResetPasswordDialog() {
  const { close } = useModals();
  const [person, setPerson] = useState<Person | null>(null);
  const [createReset, { data, error }] = useMutation(CREATE_PASSWORD_RESET);
  useHotkeys('Escape', () => close(), { enableOnFormTags: true });

  const reset = data?.createPasswordReset;
  const makeLinkFor = (chosen: Person) => {
    setPerson(chosen);
    // A failure shows from `error`.
    createReset({ variables: { userId: chosen.id } }).catch(() => undefined);
  };

  return (
    <MacDialog title="Reset a Password" modal>
      {!person ? (
        <>
          <PeopleSearch
            label="Who forgot their password?"
            name="reset_password_search"
            hint="and choose who to make a link for"
            onChoose={makeLinkFor}
          />
          <DialogButtons>
            <Button theme="SECONDARY" onClick={() => close()}>
              Cancel
            </Button>
          </DialogButtons>
        </>
      ) : (
        <LinkToSend
          link={
            reset ? `${window.location.origin}/reset/${reset.code}` : undefined
          }
          // Null is for someone who is no longer an admin.
          failed={error !== undefined || reset === null}
          shareTitle="Choose a new Msgr password"
          note={
            reset && (
              <>
                It expires on{' '}
                {new Date(reset.expiresAt).toLocaleString(undefined, {
                  weekday: 'long',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
                . Until it’s used, their old password still works.
              </>
            )
          }
        >
          Send this link to <PixelText text={person.name} /> ({person.email}).
          It lets them choose a new password, once, and signs them out
          everywhere else.
        </LinkToSend>
      )}
    </MacDialog>
  );
}
