import {
  invalidInput,
  notFound,
  tooManyAttempts,
  unavailable,
  type InvalidInput,
  type NotFound,
  type TooManyAttempts,
  type Unavailable,
} from '../domain/errors.js';
import {
  InviteCode,
  inviteMail,
  newInvite,
  type Invite,
} from '../domain/invite.js';
import { err, ok, type Result } from '../domain/result.js';
import { Email, type User } from '../domain/user.js';
import type { Dependencies } from './ports.js';

export type InviteService = ReturnType<typeof createInviteService>;

export function createInviteService({
  repositories,
  inviteCodes,
  mailer,
  site,
  codeThrottle,
  clock,
}: Dependencies) {
  return {
    /** A single-use invite from the viewer, for someone new. */
    async create(viewer: User): Promise<Invite> {
      const invite = newInvite(inviteCodes(), viewer.id, clock());
      await repositories.invites.create(invite);
      return invite;
    },

    /**
     * Emails an invite's link to someone new, in the viewer's name. It says
     * so if they're here already: anyone signed in can look for an email.
     */
    async email(
      viewer: User,
      input: { readonly code: string; readonly email: string }
    ): Promise<
      Result<true, InvalidInput | NotFound | TooManyAttempts | Unavailable>
    > {
      const email = Email.parse(input.email);
      if (!email.ok) return email;
      const code = InviteCode.parse(input.code);
      if (!code.ok) return code;
      if (!(await repositories.invites.isRedeemable(code.value, clock()))) {
        return err(notFound('Invite'));
      }
      const here = await repositories.users.findCredentials(email.value);
      if (here) {
        return err(
          invalidInput(
            'email',
            `${here.user.name} is here already, with this email`
          )
        );
      }
      // It can write to anyone, so nobody sends many, and nobody gets many.
      if (
        !codeThrottle.attempt(`inviter:${viewer.id}`) ||
        !codeThrottle.attempt(`invitee:${email.value}`)
      ) {
        return err(tooManyAttempts());
      }
      const link = new URL(`/invite/${code.value}`, site).href;
      try {
        await mailer.send(email.value, inviteMail(viewer.name, link));
        return ok(true);
      } catch (error) {
        console.error('Emailing an invite failed', error);
        return err(unavailable('The mail service', false));
      }
    },

    /** Whether a code can still let someone join. Used, expired and made-up look the same. */
    async isRedeemable(raw: string): Promise<boolean> {
      const code = InviteCode.parse(raw);
      return (
        code.ok &&
        (await repositories.invites.isRedeemable(code.value, clock()))
      );
    },
  };
}
