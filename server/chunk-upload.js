import express from 'express';
import {createHash, randomUUID} from 'node:crypto';
import {checkVideoBranch, github, GitHubRequestError, isPrivateVideoRepo, putChunk, videoDirectory} from './github.js';

const chunkBytes = 8 * 1024 * 1024;
const videoTypes = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska'];

export function registerChunkUploads(app, {auth, db, check, nameOf, uuid, active, deletingFolders, maxUploadMB}) {
 app.post('/api/uploads', auth, async (req, res) => {
  const {fileName, mime, size, folderId = null} = req.body ?? {};
  if (!videoTypes.includes(mime) || !Number.isSafeInteger(size) || size < 1 ||
      (folderId !== null && (typeof folderId !== 'string' || !uuid(folderId)))) {
   return res.status(400).json({error:'Thông tin video hoặc thư mục không hợp lệ.'});
  }
  if (size > maxUploadMB * 1048576) return res.status(413).json({error:'Video vượt dung lượng cho phép.'});
  const name = nameOf(fileName);
  if (active.has(req.uid)) return res.sendStatus(409);
  active.add(req.uid);
  try {
   if (folderId && (deletingFolders.has(req.uid + '/' + folderId.toLowerCase()) ||
    !check(await db.from('folders').select('id').eq('id', folderId).eq('user_id', req.uid).maybeSingle()))) {
    return res.status(400).json({error:'Thư mục không tồn tại hoặc đang được xóa.'});
   }
   if (!await isPrivateVideoRepo()) return res.status(409).json({error:'Chưa thể lưu video.'});
   await checkVideoBranch();
   const id = randomUUID();
   const dimension = key => {
    const value = Number(req.body[key]);
    return Number.isFinite(value) && value > 0 ? value : null;
   };
   check(await db.from('videos').insert({id, user_id:req.uid, folder_id:folderId, name, mime, size,
    width:dimension('width'), height:dimension('height'), duration:dimension('duration')}));
   res.status(201).json({id, chunkBytes});
  } finally {
   active.delete(req.uid);
  }
 });

 const parsePart = express.raw({type:'application/octet-stream', limit:chunkBytes});
 app.put('/api/uploads/:id/:part', auth, async (req, res) => {
  const {id, part} = req.params;
  const index = Number(part);
  if (!uuid(id) || !/^\d{1,5}$/.test(part)) return res.sendStatus(400);
  if (active.has(req.uid) || active.size >= 2) return res.sendStatus(429);
  active.add(req.uid);
  try {
   await new Promise((resolve, reject) => parsePart(req, res, error => error ? reject(error) : resolve()));
   if (!Buffer.isBuffer(req.body)) return res.sendStatus(400);
   const owned = query => query.eq('id', id).eq('user_id', req.uid);
   const video = check(await owned(db.from('videos').select('size,status,chunks,folder_id')).maybeSingle());
   if (!video) return res.sendStatus(404);
   if (!['uploading', 'ready'].includes(video.status) ||
       (video.folder_id && deletingFolders.has(req.uid + '/' + video.folder_id))) return res.sendStatus(409);
   const expected = Math.min(chunkBytes, Number(video.size) - index * chunkBytes);
   if (expected < 1 || req.body.length !== expected) return res.sendStatus(400);
   const sha = createHash('sha1').update('blob ' + req.body.length + '\0').update(req.body).digest('hex');
   if (index < video.chunks.length) return res.sendStatus(video.chunks[index].sha === sha ? 204 : 409);
   if (video.status !== 'uploading' || index !== video.chunks.length) return res.sendStatus(409);

   const path = videoDirectory(req.uid, id.toLowerCase()) + '/' + String(index).padStart(5, '0') + '.part';
   const chunk = await savePart(path, sha, req.body);
   const status = index * chunkBytes + expected === Number(video.size) ? 'ready' : 'uploading';
   const updated = check(await owned(db.from('videos').update({chunks:[...video.chunks, chunk], status}))
    .eq('status', 'uploading').select('id').maybeSingle());
   if (!updated) return res.sendStatus(409);
   res.sendStatus(204);
  } finally {
   active.delete(req.uid);
  }
 });
}

async function savePart(path, sha, bytes) {
 try {
  return await putChunk(path, bytes);
 } catch (error) {
  if (!(error instanceof GitHubRequestError) || ![409, 422].includes(error.upstreamStatus)) throw error;
  const branch = process.env.GITHUB_BRANCH || 'main';
  const response = await github('/contents/' + path + '?ref=' + encodeURIComponent(branch), {allowMissing:true});
  if (response.status === 404) {
   await response.body?.cancel();
   throw error;
  }
  const existing = await response.json();
  if (existing.sha !== sha || existing.size !== bytes.length) throw error;
  return {path, sha, size:bytes.length};
 }
}
