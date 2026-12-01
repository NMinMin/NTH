import {once} from 'node:events';

export async function streamEdgeVideo(res, parts, getChunk) {
 const controller = new AbortController();
 const {signal} = controller;
 res.once('close', () => controller.abort());
 try {
  for (const {sha, from, to} of parts) {
   const response = await getChunk(sha, signal);
   const reader = response.body.getReader();
   let offset = 0;
   try {
    while (offset < to) {
     signal.throwIfAborted();
     const {done, value} = await reader.read();
     if (done) throw Error('Incomplete video part');
     const end = offset + value.length;
     if (end > from && !res.write(value.subarray(Math.max(0, from - offset), to - offset))) {
      await once(res, 'drain', {signal});
     }
     offset = end;
    }
   } finally {
    await reader.cancel().catch(() => {});
   }
  }
  res.end();
 } catch (error) {
  if (res.headersSent) res.destroy(error);
  else {
   res.removeHeader('Content-Length');
   res.removeHeader('Content-Range');
   res.removeHeader('Content-Disposition');
   res.status(502).end();
  }
 }
}
