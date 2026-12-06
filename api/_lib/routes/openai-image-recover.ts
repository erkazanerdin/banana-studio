import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, createUserScopedClient, requireUser } from '../auth.js';
import { readStoredImageWithRetry, signedMediaUrl } from '../imageStorage.js';
import { normalizeHermesRaster } from '../hermesImage.js';
import { RECOVERABLE_IMAGE_MODELS } from '../../../src/lib/images/openaiImage.js';

export const config = { maxDuration: 60 };
const withinDeadline = async <T>(work: PromiseLike<T>, deadline: number): Promise<T> => {
  const remaining = Math.min(10_000, deadline - Date.now());
  if (remaining <= 0) throw new Error('Image recovery timed out. Try again shortly.');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error('Image recovery timed out. Try again shortly.')), remaining); })]);
  } finally { if (timer) clearTimeout(timer); }
};
const storageFailure = (stage: string, generationId: string, error: any) => {
  const status = Number(error?.statusCode || error?.status);
  console.warn('Image recovery storage read failed', {
    generationId,
    stage,
    storageStatus: Number.isFinite(status) && status > 0 ? status : null,
    storageErrorName: typeof (error?.storageErrorName || error?.name) === 'string' ? String(error.storageErrorName || error.name).slice(0, 60) : 'unknown',
  });
  return status >= 400 && status <= 599
    ? `Supabase Storage could not be checked (HTTP ${status}). The image was not regenerated; try recovery again shortly.`
    : 'Supabase Storage could not be checked. The image was not regenerated; try recovery again shortly.';
};

/** Recover an existing object only. This endpoint never calls an image provider. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res);
  if (!user) return;
  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid request body' }); }
  if (typeof body?.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(body.id)) return res.status(400).json({ error: 'Invalid generation ID' });
  const db = createUserScopedClient(req);
  const { data: row, error } = await db.from('generations').select('id, image_model, status, metadata')
    .eq('id', body.id).eq('user_id', user.id).maybeSingle();
  if (error) return res.status(503).json({ error: 'Could not check the saved generation. Try recovery again shortly.' });
  if (!row || !RECOVERABLE_IMAGE_MODELS.includes(row.image_model)) return res.status(404).json({ error: 'Saved image generation not found.' });
  // Do not race a live worker or overwrite a still-changing metadata object.
  const startedAt = Number(row.metadata?.openaiStartedAt);
  if (row.status === 'processing' && (!startedAt || Date.now() - startedAt < 330_000)) {
    return res.status(409).json({ error: 'This generation is still processing. Wait before recovering it.' });
  }
  const format = row.metadata?.openaiImageOptions?.outputFormat;
  const preferred = format === 'jpeg' ? 'jpg' : format === 'webp' ? 'webp' : 'png';
  // The generation row above proves the caller owns this exact user/id path.
  // Use server storage for the resulting private object: Storage RLS may reject
  // a caller-scoped read even when the object exists, which used to turn a
  // recoverable image into a generic 503. The path is assembled only from the
  // authenticated user and validated generation id.
  const serviceDb = createServiceRoleClient();
  if (!serviceDb) return res.status(503).json({ error: 'Secure storage access is unavailable. Try recovery again shortly.' });
  const storage = serviceDb.storage.from('media');
  const hermesTransferStorage = storage;
  const deadline = Date.now() + 45_000;
  let recoveredTransferPath: string | null = null;
  let storageReadFailure: string | null = null;
  for (const extension of new Set([preferred, 'png', 'jpg', 'webp'])) {
    // Never trust a client or stored URL/path to choose another user's object.
    const path = `openai/${user.id}/${body.id}.${extension}`;
    let file;
    try { file = await withinDeadline(readStoredImageWithRetry(storage, path, row.metadata?.imageOutputSha256), deadline); }
    catch (error: any) {
      storageReadFailure ??= storageFailure('gallery', body.id, error);
      file = null;
    }
    if (!file) {
      // Hermes uploads its result to a short lived, user-scoped transfer path
      // before the worker copies it into the normal gallery namespace. Signed
      // upload objects may not have an end-user owner_id, so this one temporary
      // path is checked by service role after the generation row above proves
      // the caller owns the generation. The provider is never called again.
      let transferPath = `${user.id}/hermes-transfer/${body.id}.${extension}`;
      let transferred;
      try { transferred = await withinDeadline(readStoredImageWithRetry(hermesTransferStorage, transferPath), deadline); }
      catch (error: any) {
        storageReadFailure ??= storageFailure('hermes-transfer-user-first', body.id, error);
        transferred = null;
      }
      if (!transferred) {
        transferPath = `hermes-transfer/${user.id}/${body.id}.${extension}`;
        try { transferred = await withinDeadline(readStoredImageWithRetry(hermesTransferStorage, transferPath), deadline); }
        catch (error: any) {
          storageReadFailure ??= storageFailure('hermes-transfer-legacy', body.id, error);
          transferred = null;
        }
      }
      if (transferred) {
        let blob;
        try { blob = await withinDeadline(hermesTransferStorage.download(transferPath), deadline); }
        catch { return res.status(503).json({ error: 'The saved Hermes image could not be copied into the gallery.' }); }
        if (blob.error || !blob.data) return res.status(503).json({ error: 'The saved Hermes image could not be copied into the gallery.' });
        const contentType = extension === 'jpg' ? 'image/jpeg' : extension === 'webp' ? 'image/webp' : 'image/png';
        let saved;
        try { saved = await withinDeadline((async () => storage.upload(path, Buffer.from(await blob.data.arrayBuffer()), { contentType, upsert: true }))(), deadline); }
        catch { return res.status(503).json({ error: 'The saved Hermes image could not be copied into the gallery.' }); }
        if (saved.error) return res.status(503).json({ error: 'The saved Hermes image could not be copied into the gallery.' });
        try { file = await withinDeadline(readStoredImageWithRetry(storage, path), deadline); }
        catch { return res.status(503).json({ error: 'The copied Hermes image could not be verified.' }); }
        if (file) recoveredTransferPath = transferPath;
      }
    }
    if (!file) continue;
    let url: string;
    try { url = await withinDeadline(signedMediaUrl(storage, path), deadline); }
    catch { return res.status(503).json({ error: 'The image exists, but private access could not be created. Try recovery again shortly.' }); }
    const metadata = { ...row.metadata, imageOutputSize: file.size, imageOutputBytes: file.bytes, imageStoragePath: path, storageRecoveredAt: Date.now() };
    delete metadata.error;
    const { error: saveError } = await withinDeadline(db.from('generations').update({ status: 'completed', url: '', storage_path: path, metadata })
      .eq('id', body.id).eq('user_id', user.id), deadline);
    if (saveError) return res.status(503).json({ error: 'The image exists, but its gallery record could not be restored. Try recovery again shortly.' });
    if (recoveredTransferPath) await withinDeadline(hermesTransferStorage.remove([recoveredTransferPath]), deadline).catch(() => {});
    return res.status(200).json({ id: body.id, url, storagePath: path, metadata });
  }
  if (storageReadFailure) return res.status(503).json({ error: storageReadFailure });
  // Some Hermes tools save an accepted raster format that the gallery only
  // recognizes after normalization. Recover it as canonical PNG, still from
  // this user's exact transfer key and without calling the provider.
  for (const extension of ['avif', 'gif', 'tif', 'bmp']) {
    for (const transferPath of [`${user.id}/hermes-transfer/${body.id}.${extension}`, `hermes-transfer/${user.id}/${body.id}.${extension}`]) {
      try {
        const download = await withinDeadline(hermesTransferStorage.download(transferPath), deadline);
        if (download.error || !download.data) continue;
        const bytes = Buffer.from(await withinDeadline(download.data.arrayBuffer(), deadline));
        const normalized = await withinDeadline(normalizeHermesRaster(bytes), deadline);
        const path = `openai/${user.id}/${body.id}.png`;
        const saved = await withinDeadline(storage.upload(path, normalized, { contentType: 'image/png', upsert: true }), deadline);
        if (saved.error) continue;
        const file = await withinDeadline(readStoredImageWithRetry(storage, path), deadline);
        if (!file) continue;
        const url = await withinDeadline(signedMediaUrl(storage, path), deadline);
        const metadata = { ...row.metadata, imageOutputSize: file.size, imageOutputBytes: file.bytes, imageStoragePath: path, storageRecoveredAt: Date.now() };
        delete metadata.error;
        const { error: saveError } = await withinDeadline(db.from('generations').update({ status: 'completed', url: '', storage_path: path, metadata })
          .eq('id', body.id).eq('user_id', user.id), deadline);
        if (saveError) return res.status(503).json({ error: 'The image exists, but its gallery record could not be restored. Try recovery again shortly.' });
        await withinDeadline(hermesTransferStorage.remove([transferPath]), deadline).catch(() => {});
        return res.status(200).json({ id: body.id, url, storagePath: path, metadata });
      } catch (error: any) {
        if (Date.now() >= deadline) {
          console.warn('Hermes image recovery exceeded its storage deadline', { generationId: body.id, storageCode: error?.statusCode || error?.name || 'timeout' });
          return res.status(503).json({ error: 'Storage is responding too slowly to finish recovery. The saved image was not regenerated; try recovery again shortly.' });
        }
      }
    }
  }
  return res.status(404).json({ error: 'No intact saved image file was found for this generation. Recovery did not generate another image or incur a new generation charge.' });
}
