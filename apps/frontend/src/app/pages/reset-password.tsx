import { useState } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { CombinedGraphQLErrors } from '@apollo/client';
import { useNavigate, useParams } from 'react-router-dom';
import { gql } from '../../lib/__generated__';
import { forgetOutbox } from '../data/outbox';
import { useSessionChange } from '../hooks/use-session-change';
import AlertBanner from '../../sacred/components/AlertBanner';
import Button from '../../sacred/components/Button';
import Divider from '../../sacred/components/Divider';
import Input from '../../sacred/components/Input';
import { COMPUTER } from '../components/icons';
import { LoadingState } from '../components/LoadingState';
import {
  DialogButtons,
  DialogMessage,
  MacDialog,
} from '../components/MacDialog';
import { MenuBar } from '../components/MenuBar';
import { Muted } from '../components/Muted';
import { PixelIcon } from '../components/PixelIcon';
import { PixelText } from '../components/PixelText';
import { ThemeMenu } from '../components/ThemeMenu';
import styles from './page.module.css';

const PASSWORD_RESET_USER = gql(`
  query PasswordResetUser($code: String!) {
    passwordResetUser(code: $code) {
      id
      name
      email
    }
  }
`);

const RESET_PASSWORD = gql(`
  mutation ResetPassword($code: String!, $password: String!) {
    resetPassword(code: $code, password: $password) {
      user {
        id
      }
    }
  }
`);

/** The server's own answer to a password it didn't take, if it gave one. */
const refusal = (error: unknown) =>
  CombinedGraphQLErrors.is(error) ? error.errors[0] : undefined;

/**
 * Where a password reset's link lands: "/reset/:code". Whoever is signed in
 * here already may well be its person, so it asks all the same.
 */
export function ResetPasswordPage() {
  const { code = '' } = useParams<{ code: string }>();
  const changeSession = useSessionChange();
  const reset = useQuery(PASSWORD_RESET_USER, { variables: { code } });
  const [password, setPassword] = useState('');

  // The session arrives as an httpOnly cookie.
  const [resetPassword, { loading, error }] = useMutation(RESET_PASSWORD, {
    onCompleted: () => changeSession('/'),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Nothing the last person sent may go once the cookie is someone else's.
    forgetOutbox();
    try {
      await resetPassword({ variables: { code, password } });
    } catch {
      // Shown from `error`.
    }
  };

  // Only the first time: asked again on coming back from another app, the
  // form keeps what's typed.
  if (reset.loading && !reset.data) {
    return <LoadingState label="Connecting" fill />;
  }
  // Spent since it opened, too: likely by the first try, whose answer was lost.
  if (
    reset.data?.passwordResetUser === null ||
    refusal(error)?.extensions?.['code'] === 'NOT_FOUND'
  ) {
    return <SpentLink />;
  }
  const user = reset.data?.passwordResetUser;

  return (
    <div className={styles.screen}>
      <MenuBar menus={<ThemeMenu />} />
      <main className={styles.desktop}>
        <MacDialog title="New Password">
          <div className={styles.welcome}>
            <PixelIcon bitmap={COMPUTER} scale={3} />
            <h1 className={styles.headline}>
              {user ? (
                <>
                  Hello, <PixelText text={user.name} />.
                </>
              ) : (
                'Welcome back.'
              )}
            </h1>
            <Muted>Choose a new password, and you’re in.</Muted>
          </div>
          <Divider />
          <form onSubmit={handleSubmit} className={styles.form}>
            {error && (
              <div role="alert">
                <AlertBanner>
                  {refusal(error)?.message ??
                    'Could not reach Msgr. Try again in a moment.'}
                </AlertBanner>
              </div>
            )}
            {/* Never seen: tells a password manager whose password this is. */}
            <input
              type="text"
              name="email"
              autoComplete="username"
              value={user?.email ?? ''}
              readOnly
              hidden
            />
            <Input
              label="New password"
              type="password"
              name="password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              autoFocus
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <DialogButtons>
              {loading ? (
                <Button isDisabled>Signing In</Button>
              ) : (
                <Button type="submit">Save and Sign In</Button>
              )}
            </DialogButtons>
            {user && <Muted>You sign in with {user.email}.</Muted>}
          </form>
        </MacDialog>
      </main>
    </div>
  );
}

/** Used, replaced, expired and made-up links look the same. */
function SpentLink() {
  const navigate = useNavigate();
  return (
    <div className={styles.screen}>
      <MenuBar menus={<ThemeMenu />} />
      <main className={styles.desktop}>
        <MacDialog title="New Password">
          <DialogMessage icon={COMPUTER}>
            <p className={styles.title}>
              This link has been used or has expired.
            </p>
            <Muted>
              Ask for a new one, or sign in if you’ve chosen your password.
            </Muted>
          </DialogMessage>
          <DialogButtons>
            <Button autoFocus onClick={() => navigate('/login')}>
              Sign In
            </Button>
          </DialogButtons>
        </MacDialog>
      </main>
    </div>
  );
}

export default ResetPasswordPage;
