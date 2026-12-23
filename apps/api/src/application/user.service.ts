import { Admin } from '../domain/admin.js';
import {
  invalidInput,
  notFound,
  type InvalidInput,
  type NotFound,
} from '../domain/errors.js';
import { err, ok, type Result } from '../domain/result.js';
import { pictureVersion, type RawPicture } from '../domain/picture.js';
import {
  Email,
  Profile,
  SearchTerm,
  UserId,
  type User,
} from '../domain/user.js';
import type { Dependencies } from './ports.js';

export type UserService = ReturnType<typeof createUserService>;

export function createUserService({
  repositories,
  pictures,
  profileEvents,
  admins,
}: Dependencies) {
  return {
    /**
     * People the viewer could start a chat with, the viewer among them: with
     * themselves, it's their self chat.
     */
    async search(
      viewer: User,
      query: string
    ): Promise<Result<User[], InvalidInput>> {
      const term = SearchTerm.parse(query);
      if (!term.ok) return term;
      return ok(
        await repositories.users.search(term.value, {
          limit: SearchTerm.RESULT_LIMIT,
        })
      );
    },

    /**
     * Replaces the viewer's name and picture (null for the default), and
     * tells them and everyone who shares a chat with them.
     */
    async updateProfile(
      viewer: User,
      input: { readonly name: string; readonly avatar: RawPicture | null }
    ): Promise<Result<User, InvalidInput>> {
      const profile = Profile.parse(input, pictures);
      if (!profile.ok) return profile;
      const user = await repositories.users.saveProfile(
        viewer.id,
        profile.value
      );
      const chats = await repositories.chats.findByParticipant(viewer.id);
      const everyone = new Set([
        viewer.id,
        ...chats.flatMap((chat) => chat.participantIds),
      ]);
      await profileEvents.publish(user, [...everyone]);
      return ok(user);
    },

    /**
     * Gives someone another email, for their codes to go to: they typed one
     * that isn't theirs, or lost it. Only an admin may, whose word is taken
     * for it. Their sessions go on; codes sent to the one before are no use.
     * An admin stays one: `ADMIN_EMAILS` has to have the new email first.
     */
    async changeEmail(
      _admin: Admin,
      userId: string,
      rawEmail: string
    ): Promise<Result<User, InvalidInput | NotFound>> {
      const email = Email.parse(rawEmail);
      if (!email.ok) return email;
      const [user] = await repositories.users.findByIds([UserId(userId)]);
      if (!user) return err(notFound('User'));
      if (Admin.admit(user, admins) && !admins.includes(email.value)) {
        return err(
          invalidInput(
            'email',
            'They run Msgr by their email. Add the new one to ADMIN_EMAILS first'
          )
        );
      }
      const saved = await repositories.users.saveEmail(user.id, email.value);
      return saved.ok
        ? saved
        : err(invalidInput('email', 'Someone else has this email'));
    },

    /**
     * Someone's avatar as it is now, at the version asked for; any other
     * answers as missing. Anyone signed in may see anyone's, as `search` does.
     */
    async avatar(
      viewer: User,
      userId: string,
      version: string
    ): Promise<Result<Uint8Array<ArrayBuffer>, NotFound>> {
      const [user] = await repositories.users.findByIds([UserId(userId)]);
      const avatar = user?.avatar;
      return avatar && pictureVersion(avatar) === version
        ? ok(avatar.deflated)
        : err(notFound('User'));
    },

    /** Every change to the profile of someone who shares a chat with the viewer, theirs included. */
    profileChanges(viewer: User): AsyncIterableIterator<User> {
      return profileEvents.subscribe(viewer.id);
    },
  };
}
