/** A session token for curl: node src/token-cli.ts acme (or admin). Same secret as the server. */
import { issue } from './auth/token.ts';
import { parseWho } from './server/input.ts';

const who = parseWho(process.argv[2]);
const secret = process.env['SESSION_SECRET'] ?? 'local-development-secret-not-for-production';

console.log(issue(who === 'admin' ? { sub: 'admin', role: 'admin' } : { sub: who, role: 'client' }, secret));
