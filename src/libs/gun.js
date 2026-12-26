import Gun from 'gun/gun';
import { resolvePeers } from './peers';
// NOTE: 'gun/sea' is deliberately NOT imported anymore — Gun user
// accounts (username+password keypairs) were retired in favour of the
// Dawn standard email sign-in (see src/libs/auth.js + worker/). The
// graph itself is unchanged: queues, votes and pages are plain nodes.

const gun = Gun({
  peers: resolvePeers(process.env.NEXT_PUBLIC_GUN_PEERS),
});

export default gun;
