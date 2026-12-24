import { useApolloClient, useMutation } from '@apollo/client/react';
import { useNavigate } from 'react-router-dom';
import { gql } from '../../lib/__generated__';
import { showBadge } from '../browser/badge';
import { forget } from '../browser/storage';
import { liveConnection } from '../data/client';
import { forgetMedia } from '../data/media';
import { forgetOutbox } from '../data/outbox';
import { leaveCall } from './use-call';
import { useForgetBrowser } from './use-notifications';

/**
 * Signing in, joining or logging out: `ask` has the server change who the
 * viewer is, and answers where to go; if it rejects, they are who they were.
 * Everything cached belongs to the previous viewer, down to "nobody is signed
 * in", and their pictures, movies and sounds too, and their app's badge, so
 * forget it all before going on; otherwise the app keeps acting for the old one.
 */
export function useSessionChange() {
  const client = useApolloClient();
  const navigate = useNavigate();

  return async (ask: () => Promise<string>) => {
    // Nothing the last person says or sent may go once the cookie is someone
    // else's: not their call, nor what waited to be sent.
    leaveCall();
    forgetOutbox();
    const to = await ask();
    forgetMedia();
    // A call or a message begun meanwhile was theirs, and is let go too.
    leaveCall();
    forgetOutbox();
    // Nor does a code asked for before wait for anyone now.
    forget('codeRequest');
    liveConnection.forget();
    showBadge(0);
    await client.clearStore();
    navigate(to);
  };
}

const LOGOUT = gql(`
  mutation Logout {
    logout
  }
`);

/**
 * Logs out, then shows the login page. The server lets go of this browser's
 * notifications first, while the viewer is still signed in. Neither failing
 * keeps anyone here: signing in again replaces the session anyway.
 */
export function useLogOut() {
  const [logout] = useMutation(LOGOUT);
  const forgetBrowser = useForgetBrowser();
  const changeSession = useSessionChange();

  return () =>
    changeSession(async () => {
      await forgetBrowser().catch(() => undefined);
      await logout().catch(() => undefined);
      return '/login';
    });
}
