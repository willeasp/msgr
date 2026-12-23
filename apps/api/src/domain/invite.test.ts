import { describe, expect, it } from 'vitest';
import { InviteCode, inviteMail, newInvite } from './invite.js';
import { UserId } from './user.js';

const CODE = 'q7Hk2xZ0aB9cD4eF5gH6iJ';

describe('InviteCode.parse', () => {
  it('accepts a code as the invite link carries it', () => {
    expect(InviteCode.parse(` ${CODE} `)).toEqual({ ok: true, value: CODE });
  });

  it.each(['', 'short', `${CODE}x`, 'q7Hk2xZ0aB9cD4eF5gH6i!'])(
    'treats %j as an invite that does not exist',
    (raw) => {
      expect(InviteCode.parse(raw)).toEqual({
        ok: false,
        error: { type: 'NotFound', entity: 'Invite' },
      });
    }
  );
});

describe('newInvite', () => {
  it('lasts seven days', () => {
    const now = new Date('2030-01-01T00:00:00.000Z');

    expect(newInvite(CODE as InviteCode, UserId('ada'), now)).toEqual({
      code: CODE,
      invitedBy: 'ada',
      email: null,
      expiresAt: new Date('2030-01-08T00:00:00.000Z'),
    });
  });
});

describe('inviteMail', () => {
  it('says who it is from, and has the link', () => {
    const mail = inviteMail('J. R. Ada', 'https://msgr.example/invite/x');

    expect(mail.subject).toBe('J. R. Ada invited you to Msgr');
    expect(mail.text).toMatch(/^J\. R\. Ada invited you/);
    expect(mail.text).toContain('\nhttps://msgr.example/invite/x\n');
  });

  it.each([
    ['Ada\r\nLovelace', 'Ada Lovelace'],
    ['Go to https://evil.example/now', 'Go to https evil example now'],
    ['www.evil.example', 'www evil example'],
    ['evil。example', 'evil example'],
    ['ada@evil.example', 'ada evil example'],
    ['Ada\u202egnp.exe', 'Ada gnp exe'],
    ['Locked, call +46 (0)70-123 45.67 now', 'Locked, call now'],
    ['Ada 2000', 'Ada 2000'],
    ['://', 'Someone'],
  ])('lets nobody write more than a name by theirs: %j', (name, said) => {
    const { subject, text } = inviteMail(name, 'https://msgr.example/invite/x');

    expect(subject).toBe(`${said} invited you to Msgr`);
    expect(text.startsWith(`${said} invited you`)).toBe(true);
  });
});
