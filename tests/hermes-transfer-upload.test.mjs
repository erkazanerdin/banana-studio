import test from 'node:test';
import assert from 'node:assert/strict';
import { hermesTransferPath, issueHermesImageTransfer, verifyHermesImageTransfer } from '../api/_lib/hermesImageTransfer.ts';

test('Hermes upload path is isolated to one user and generation', () => {
  assert.equal(hermesTransferPath({ userId: 'u1', generationId: 'job_123', extension: 'png', expiresAt: 0 }), 'u1/hermes-transfer/job_123.png');
});

test('Hermes transfer token is scoped to one user, generation, format, and short expiry', () => {
  const previous = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-secret';
  try {
    const transfer = { userId: '783cca1f-c1a1-483e-9db3-af6e78873110', generationId: 'job_123', extension: 'png', expiresAt: Date.now() + 60_000 };
    const token = issueHermesImageTransfer(transfer);
    assert.deepEqual(verifyHermesImageTransfer(token), transfer);
    assert.equal(verifyHermesImageTransfer(`${token}x`), null);
    assert.equal(verifyHermesImageTransfer(issueHermesImageTransfer({ ...transfer, expiresAt: Date.now() - 1 })), null);
  } finally {
    if (previous === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previous;
  }
});
