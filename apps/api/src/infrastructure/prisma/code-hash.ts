import { createHash } from 'node:crypto';

/**
 * What a row keeps of a link's secret code: enough to recognise it, and no
 * use to whoever reads a leaked database.
 */
export const codeHash = (code: string) =>
  createHash('sha256').update(code).digest('hex');
