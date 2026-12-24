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

const CREATE_SIGN_IN_LINK = gql(`
  mutation CreateSignInLink($userId: ID!) {
    createSignInLink(userId: $userId) {
      code
      expiresAt
    }
  }
`);

/**
 * Makes a link that signs in someone who can't get at their email. From
 * Special → Send a Sign-In Link…, which only admins have.
 */
export function SignInLinkDialog() {
  const { close } = useModals();
  const [person, setPerson] = useState<Person | null>(null);
  const [createLink, { data, error }] = useMutation(CREATE_SIGN_IN_LINK);
  useHotkeys('Escape', () => close(), { enableOnFormTags: true });

  const link = data?.createSignInLink;
  const makeLinkFor = (chosen: Person) => {
    setPerson(chosen);
    // A failure shows from `error`.
    createLink({ variables: { userId: chosen.id } }).catch(() => undefined);
  };

  return (
    <MacDialog title="Send a Sign-In Link" modal>
      {!person ? (
        <>
          <PeopleSearch
            label="Who can’t sign in?"
            name="sign_in_link_search"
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
            link ? `${window.location.origin}/reset/${link.code}` : undefined
          }
          // Null is for someone who is no longer an admin.
          failed={error !== undefined || link === null}
          shareTitle="Sign in to Msgr"
          note={
            link && (
              <>
                It expires on{' '}
                {new Date(link.expiresAt).toLocaleString(undefined, {
                  weekday: 'long',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
                . Send it to nobody else: whoever opens it signs in as them.
              </>
            )
          }
        >
          Send this link to <PixelText text={person.name} /> ({person.email}).
          It signs them in, once, and signs them out everywhere else.
        </LinkToSend>
      )}
    </MacDialog>
  );
}
