import { useMutation, useQuery } from '@apollo/client/react';
import { useParams } from 'react-router-dom';
import { gql } from '../../lib/__generated__';
import Button from '../../sacred/components/Button';
import { WelcomePage } from '../components/DialogPage';
import { LoadingState } from '../components/LoadingState';
import { DialogButtons } from '../components/MacDialog';
import { Muted } from '../components/Muted';
import { PixelText } from '../components/PixelText';
import { SpentLink } from '../components/SpentLink';
import { forgetOutbox } from '../data/outbox';
import { useAttempt } from '../hooks/use-attempt';
import { useSessionChange } from '../hooks/use-session-change';

const SIGN_IN_LINK_USER = gql(`
  query SignInLinkUser($code: String!) {
    signInLinkUser(code: $code) {
      id
      name
      email
    }
  }
`);

const USE_SIGN_IN_LINK = gql(`
  mutation UseSignInLink($code: String!) {
    useSignInLink(code: $code) {
      user {
        id
      }
    }
  }
`);

const TITLE = 'Sign In';

/**
 * Where a sign-in link lands: "/reset/:code", its address from when it reset
 * a password. It's used only when pressed, so a chat app fetching the link
 * for a preview, or a second look at it, doesn't spend it.
 */
export function SignInLinkPage() {
  const { code = '' } = useParams<{ code: string }>();
  const changeSession = useSessionChange();
  const link = useQuery(SIGN_IN_LINK_USER, { variables: { code } });
  const [redeem] = useMutation(USE_SIGN_IN_LINK);
  const { attempt, busy, error } = useAttempt();

  const signIn = async () => {
    // Nothing the last person sent may go once the cookie is someone else's.
    forgetOutbox();
    // The session arrives as an httpOnly cookie.
    await redeem({ variables: { code } });
    await changeSession('/');
  };

  if (link.loading && !link.data) {
    return <LoadingState label="Connecting" fill />;
  }
  // Spent since it opened, too: likely by the first try, whose answer was lost.
  if (link.data?.signInLinkUser === null || error?.code === 'NOT_FOUND') {
    return (
      <SpentLink title={TITLE} what="link">
        Ask for a new one, or sign in with a code by email.
      </SpentLink>
    );
  }
  const user = link.data?.signInLinkUser;

  return (
    <WelcomePage
      title={TITLE}
      headline={
        user ? (
          <>
            Hello, <PixelText text={user.name} />.
          </>
        ) : (
          'Welcome back.'
        )
      }
      hint="This link signs you in here, and out everywhere else."
      error={error?.message}
      busy={busy}
      onSubmit={() => void attempt(signIn)}
    >
      <DialogButtons>
        <Button type="submit" autoFocus isDisabled={busy}>
          Sign In
        </Button>
      </DialogButtons>
      {user && <Muted>Next time, get a code at {user.email}.</Muted>}
    </WelcomePage>
  );
}

export default SignInLinkPage;
