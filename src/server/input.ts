import { Schema } from 'effect';
import { CLIENTS, FLAGS } from '../entitlements/catalog.ts';

/** Input from forms and curl is parsed here: only known clients and flags get past. */
export const ClientId = Schema.Literals(CLIENTS);
export const Who = Schema.Union([ClientId, Schema.Literal('admin')]);
export const FlagChangeInput = Schema.Struct({ clientId: ClientId, key: Schema.Literals(FLAGS), on: Schema.Boolean });

export type FlagChangeInput = typeof FlagChangeInput.Type;

export const FlushInput = Schema.Struct({ clientId: ClientId });

export const parseWho = Schema.decodeUnknownSync(Who);
export const parseFlagChange = Schema.decodeUnknownSync(FlagChangeInput);
export const parseFlush = Schema.decodeUnknownSync(FlushInput);
