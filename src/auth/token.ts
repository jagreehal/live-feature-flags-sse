import { createHmac, timingSafeEqual } from 'node:crypto';
import { Option, Schema } from 'effect';

/**
 * The session token says who you are and nothing else. Entitlements stay out of it on purpose: a token can't be
 * changed once issued, so flags inside one would last until it expires. Flags live in a cache that can be flushed.
 */
const Session = Schema.Struct({ sub: Schema.String, role: Schema.Literals(['client', 'admin']) });

export type Session = typeof Session.Type;

const decodeSession = Schema.decodeUnknownOption(Schema.fromJsonString(Session));

const sign = (body: string, secret: string) => createHmac('sha256', secret).update(body).digest('base64url');

export const issue = (session: Session, secret: string): string => {
  const body = Buffer.from(JSON.stringify(session)).toString('base64url');

  return `${body}.${sign(body, secret)}`;
};

export const verify = (token: string | undefined, secret: string): Session | undefined => {
  const [body = '', signature = '', ...rest] = token?.split('.') ?? [];
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(signature);

  if (rest.length > 0 || expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return undefined;
  }

  return Option.getOrUndefined(decodeSession(Buffer.from(body, 'base64url').toString()));
};
