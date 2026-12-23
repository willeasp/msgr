import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { gql } from '../../lib/__generated__';
import ActionListItem from '../../sacred/components/ActionListItem';
import Button from '../../sacred/components/Button';
import Input from '../../sacred/components/Input';
import RowSpaceBetween from '../../sacred/components/RowSpaceBetween';
import { useModals } from '../../sacred/components/page/ModalContext';
import { useHotkeys } from '../../sacred/modules/hotkeys';
import { SEARCH_USERS } from './chat/NewChatModal';
import styles from './chat/NewChatModal.module.css';
import inviteStyles from './InviteDialog.module.css';
import { LoadingState } from './LoadingState';
import { DialogButtons, MacDialog } from './MacDialog';
import { Muted } from './Muted';
import { PixelText } from './PixelText';

const CREATE_PASSWORD_RESET = gql(`
  mutation CreatePasswordReset($userId: ID!) {
    createPasswordReset(userId: $userId) {
      code
      expiresAt
    }
  }
`);

const MIN_QUERY_LENGTH = 2;

type Person = {
  readonly id: string;
  readonly name: string;
  readonly email: string;
};

/**
 * Makes a link for someone who forgot their password to choose a new one.
 * From Special → Reset a Password…, which only admins have.
 */
export function ResetPasswordDialog() {
  const { close } = useModals();
  const [person, setPerson] = useState<Person | null>(null);
  useHotkeys('Escape', () => close(), { enableOnFormTags: true });

  return (
    <MacDialog title="Reset a Password" modal>
      {person ? (
        <LinkFor person={person} />
      ) : (
        <FindPerson onChoose={setPerson} />
      )}
    </MacDialog>
  );
}

function FindPerson({ onChoose }: { onChoose: (person: Person) => void }) {
  const { close } = useModals();
  const [query, setQuery] = useState('');
  const isSearching = query.length >= MIN_QUERY_LENGTH;
  const { data, loading } = useQuery(SEARCH_USERS, {
    variables: { query },
    skip: !isSearching,
  });
  const users = data?.users ?? [];

  return (
    <>
      <Input
        label="Who forgot their password?"
        name="reset_password_search"
        placeholder="Name or email"
        autoComplete="off"
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className={styles.results}>
        {!isSearching ? (
          <Muted>
            Type at least {MIN_QUERY_LENGTH} letters. You’ll get a link to send
            them.
          </Muted>
        ) : loading && !data ? (
          <LoadingState label="Searching" />
        ) : users.length > 0 ? (
          users.map((user) => (
            <ActionListItem key={user.id} onClick={() => onChoose(user)}>
              <RowSpaceBetween style={{ width: '100%', gap: '2ch' }}>
                <span className={styles.name}>
                  <PixelText text={user.name} />
                </span>
                <Muted>{user.email}</Muted>
              </RowSpaceBetween>
            </ActionListItem>
          ))
        ) : (
          <Muted>No one matches “{query}”.</Muted>
        )}
      </div>
      <DialogButtons>
        <Button theme="SECONDARY" onClick={() => close()}>
          Cancel
        </Button>
      </DialogButtons>
    </>
  );
}

/** Makes the link as it shows, as Invite a Friend… does. */
function LinkFor({ person }: { person: Person }) {
  const { close } = useModals();
  const [copied, setCopied] = useState(false);
  const [createReset, { data, error }] = useMutation(CREATE_PASSWORD_RESET);

  useEffect(() => {
    createReset({ variables: { userId: person.id } }).catch(() => undefined);
  }, [createReset, person.id]);

  const reset = data?.createPasswordReset;
  const link = reset && `${window.location.origin}/reset/${reset.code}`;

  const copy = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link);
    setCopied(true);
  };
  // Phones' own share sheet: straight into a text message.
  const canShare = typeof navigator.share === 'function';
  const share = () => {
    if (!link) return;
    // Closing the sheet without sending is no failure.
    navigator
      .share({ title: 'Choose a new Msgr password', url: link })
      .catch(() => undefined);
  };

  return (
    <>
      {/* Null is for someone who is no longer an admin. */}
      {error || (data && !reset) ? (
        <p>Could not make a link. Try again in a moment.</p>
      ) : !link ? (
        <LoadingState label="Making a link" />
      ) : (
        <>
          <p>
            Send this link to <PixelText text={person.name} /> ({person.email}).
            It lets them choose a new password, once, and signs them out
            everywhere else.
          </p>
          <p className={inviteStyles.link}>{link}</p>
          <Muted>
            It expires on{' '}
            {new Date(reset.expiresAt).toLocaleString(undefined, {
              weekday: 'long',
              hour: 'numeric',
              minute: '2-digit',
            })}
            . Until it’s used, their old password still works.
          </Muted>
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
