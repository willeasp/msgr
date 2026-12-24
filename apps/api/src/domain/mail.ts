/** An email's words. Plain text: nothing in it to track, escape or draw wrong. */
export interface Mail {
  readonly subject: string;
  readonly text: string;
}

/** No mail can go to such an address, which is whoever typed it's to put right. */
export type MailRefused = { readonly type: 'MailRefused' };
export const mailRefused = (): MailRefused => ({ type: 'MailRefused' });
