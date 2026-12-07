import { createHash } from 'node:crypto';
import type { Flags } from '../catalog.ts';

/** For sources that don't version their flags: the same values give the same version. */
export const versionOf = (flags: Flags): string =>
  createHash('sha256').update(JSON.stringify(flags)).digest('hex').slice(0, 8);
