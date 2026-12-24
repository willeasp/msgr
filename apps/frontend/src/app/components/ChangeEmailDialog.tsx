import { useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { gql } from '../../lib/__generated__';
import AlertBanner from '../../sacred/components/AlertBanner';
import Button from '../../sacred/components/Button';
import { useModals } from '../../sacred/components/page/ModalContext';
import { useHotkeys } from '../../sacred/modules/hotkeys';
import { useAttempt } from '../hooks/use-attempt';
import { EmailInput } from './EmailInput';
import { DialogButtons, MacDialog } from './MacDialog';
import { Muted } from './Muted';
import { PeopleSearch, type Person } from './PeopleSearch';
import { PixelText } from './PixelText';
import styles from './ChangeEmailDialog.module.css';

const CHANGE_EMAIL = gql(`
  mutation ChangeEmail($userId: ID!, $email: String!) {
    changeEmail(userId: $userId, email: $email) {
      id
      email
    }
  }
`);

/**
 * Gives someone another email, for the codes they sign in with to go to:
 * theirs was made up, mistyped or lost. From Special → Change an Email…,
 * which only admins have.
 */
export function ChangeEmailDialog() {
  const { close } = useModals();
  const [person, setPerson] = useState<Person | null>(null);
  useHotkeys('Escape', () => close(), { enableOnFormTags: true });

  return (
    <MacDialog title="Change an Email" modal>
      {person ? (
        <NewEmail person={person} />
      ) : (
        <>
          <PeopleSearch
            label="Whose email is wrong?"
            name="change_email_search"
            hint="and choose who to change it for"
            onChoose={setPerson}
          />
          <DialogButtons>
            <Button theme="SECONDARY" onClick={() => close()}>
              Cancel
            </Button>
          </DialogButtons>
        </>
      )}
    </MacDialog>
  );
}

function NewEmail({ person }: { person: Person }) {
  const { close } = useModals();
  const [email, setEmail] = useState('');
  const [change, { data }] = useMutation(CHANGE_EMAIL);
  const { attempt, busy, error } = useAttempt();
  const changed = data?.changeEmail;

  if (changed) {
    return (
      <>
        <p>
          Codes for <PixelText text={person.name} /> now go to {changed.email}.
        </p>
        <Muted>
          They stay signed in where they are. If someone else has been in, send
          them a sign-in link too: it signs everyone else out.
        </Muted>
        <DialogButtons>
          <Button autoFocus onClick={() => close()}>
            Done
          </Button>
        </DialogButtons>
      </>
    );
  }
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        void attempt(() => change({ variables: { userId: person.id, email } }));
      }}
    >
      <p>
        Codes for <PixelText text={person.name} /> go to {person.email}.
      </p>
      {(error || changed === null) && (
        <div role="alert">
          <AlertBanner>
            {/* Null is for someone who is no longer an admin. */}
            {error?.message ?? 'Only an admin can change it.'}
          </AlertBanner>
        </div>
      )}
      <EmailInput
        label="New email"
        someoneElses
        autoFocus
        value={email}
        onChange={setEmail}
      />
      <Muted>
        Check it twice: whoever reads mail there can sign in as them.
      </Muted>
      <DialogButtons>
        <Button theme="SECONDARY" type="button" onClick={() => close()}>
          Cancel
        </Button>
        <Button type="submit" isDisabled={busy}>
          Change
        </Button>
      </DialogButtons>
    </form>
  );
}
