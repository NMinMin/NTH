import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server/app.js';

test('chunk upload rejects out-of-order and foreign writes, retries a part, and plays across parts', async t => {
 Object.assign(process.env, {SUPABASE_URL:'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY:'test',
  SUPABASE_SERVICE_ROLE_KEY:'test', GITHUB_TOKEN:'test', GITHUB_OWNER:'owner', GITHUB_REPO:'repo',
  GITHUB_BRANCH:'main', MEDIA_SIGNING_SECRET:'test-secret', APP_ORIGIN:'http://localhost'});
 const realFetch = globalThis.fetch;
 await import('./mock-services.js');
 t.after(() => {globalThis.fetch = realFetch;});
 const app = await createApp({edge:true});
 const server = app.listen(0, '127.0.0.1');
 t.after(() => server.close());
 await once(server, 'listening');
 const base = 'http://127.0.0.1:' + server.address().port;
 const auth = {Authorization:'Bearer valid-token'};
 const start = () => fetch(base + '/api/uploads', {method:'POST', headers:{...auth, 'Content-Type':'application/json'},
  body:JSON.stringify({fileName:'clip.mp4', mime:'video/mp4', size:8 * 1024 * 1024 + 3})});

 // This fixture simulates a missing repo and then a public repo.
 assert.equal((await start()).status, 502);
 assert.equal((await start()).status, 409);
 const created = await start();
 assert.equal(created.status, 201);
 const {id, chunkBytes} = await created.json();
 const put = (part, body, authorization = auth.Authorization) => fetch(base + '/api/uploads/' + id + '/' + part,
  {method:'PUT', headers:{Authorization:authorization, 'Content-Type':'application/octet-stream'}, body});
 const first = Buffer.alloc(chunkBytes, 65);
 const last = Buffer.from('END');
 assert.equal((await put(1, last, 'Bearer other-token')).status, 404);
 assert.equal((await put(1, last)).status, 409);
 assert.equal((await put(0, first)).status, 204);
 assert.equal((await put(0, first)).status, 204);
 assert.equal((await put(1, last)).status, 204);

 const share = await fetch(base + '/api/videos/' + id + '/share', {method:'POST', headers:auth});
 assert.equal(share.status, 201);
 const {path} = await share.json();
 const playback = await fetch(base + '/api/shared/' + path.split('#')[1] + '/media',
  {headers:{Range:'bytes=' + (chunkBytes - 2) + '-'}});
 assert.equal(playback.status, 206);
 assert.equal(await playback.text(), 'AAEND');
});
