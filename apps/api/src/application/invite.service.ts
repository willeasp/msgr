import {
  invalidInput,
  tooManyAttempts,
  type InvalidInput,
  type TooManyAttempts,
} from '../domain/errors.js';
import {
  InviteCode,
  inviteMail,
  newInvite,
  type Invite,
} from '../domain/invite.js';
import { err, type Result } from '../domain/result.js';
import { Email, type User } from '../domain/user.js';
import type { Dependencies } from './ports.js';

export type InviteService = ReturnType<typeof createInviteService>;

export function createInviteService({
  repositories,
  inviteCodes,
  mailer,
  site,
  mailThrottle,
  inviteMailThrottle,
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
     * Emails someone new an invite of their own, in the viewer's name, that
     * lets in that email alone; answers with the address. It says so if they're
     * here already: anyone signed in can look for an email.
     */
    async email(
      viewer: User,
      rawEmail: string
    ): Promise<Result<Email, InvalidInput | TooManyAttempts>> {
      const email = Email.parse(rawEmail);
      if (!email.ok) return email;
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
        !mailThrottle.attempt(`inviter:${viewer.id}`) ||
        !mailThrottle.attempt(`invitee:${email.value}`) ||
        !inviteMailThrottle.attempt('everyone')
      ) {
        return err(tooManyAttempts());
      }
      const invite = newInvite(inviteCodes(), viewer.id, clock(), email.value);
      await repositories.invites.create(invite);
      const link = new URL(`/invite/${invite.code}`, site).href;
      try {
        const outcome = await mailer.send(
          email.value,
          inviteMail(viewer.name, link)
        );
        return outcome === 'sent'
          ? email
          : err(invalidInput('email', 'No mail can go to this address'));
      } catch (error) {
        console.error('Emailing an invite failed', error);
        return err(
          invalidInput(
            'email',
            'It couldn’t be sent. Check the address, or try again in a while'
          )
        );
      }
    },

    /** Whom a code would let join; null if nobody. Used, expired and made-up look the same. */
    async findRedeemable(raw: string): Promise<Pick<Invite, 'email'> | null> {
      const code = InviteCode.parse(raw);
      return code.ok
        ? repositories.invites.findRedeemable(code.value, clock())
        : null;
    },
  };
}
