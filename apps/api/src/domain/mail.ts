/** An email's words. Plain text: nothing in it to track, escape or draw wrong. */
export interface Mail {
  readonly subject: string;
  readonly text: string;
}
