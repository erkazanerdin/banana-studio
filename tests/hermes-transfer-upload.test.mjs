import test from 'node:test';
import assert from 'node:assert/strict';
import { createHermesTransferUploadUrl, hermesTransferPath } from '../api/_lib/hermesImageTransfer.ts';

test('Hermes upload path is isolated to one user and generation', () => {
  assert.equal(hermesTransferPath({ userId: 'u1', generationId: 'job_123', extension: 'png', expiresAt: 0 }), 'u1/hermes-transfer/job_123.png');
});

test('Hermes signed upload allows idempotent retry after a lost upload response', async () => {
  const calls = [];
  const storage = {
    async createSignedUploadUrl(path, options) {
      calls.push({ path, options });
      return { data: { signedUrl: `https://storage.example/${path}?token=one-object-token` }, error: null };
    },
  };

  const first = await createHermesTransferUploadUrl(storage, 'u1/hermes-transfer/job_123.png');
  const retried = await createHermesTransferUploadUrl(storage, 'u1/hermes-transfer/job_123.png');

  assert.equal(first.signedUrl, retried.signedUrl);
  assert.deepEqual(calls.map(call => call.options), [{ upsert: true }, { upsert: true }]);
  assert.ok(calls.every(call => call.path === 'u1/hermes-transfer/job_123.png'));
});

test('Hermes transfer upload fails clearly if signed URL creation fails', async () => {
  await assert.rejects(
    createHermesTransferUploadUrl({ createSignedUploadUrl: async () => ({ data: null, error: new Error('denied') }) }, 'u1/hermes-transfer/job_123.png'),
    /temporary image upload could not be prepared/,
  );
});
