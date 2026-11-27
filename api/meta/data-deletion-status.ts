import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyMetaDeletionReceipt } from '../_lib/metaDataDeletion.js';

const page = (title: string, message: string, code = '') => `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Banana Studio</title><style>
body{margin:0;background:#0d1117;color:#e6edf3;font:16px/1.6 system-ui,sans-serif;display:grid;min-height:100vh;place-items:center}
main{max-width:620px;margin:24px;padding:32px;border:1px solid #30363d;border-radius:18px;background:#161b22}
h1{font-size:22px}p{color:#b1bac4}.code{font:13px ui-monospace,monospace;overflow-wrap:anywhere}
</style><main><h1>${title}</h1><p>${message}</p>${code ? `<p class="code">Confirmation code: ${code}</p>` : ''}</main></html>`;

export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (req.method !== 'GET') return res.status(405).send(page('Method not allowed', 'Open this status link in a browser.'));
  const query = req.query as Record<string, string | string[] | undefined>;
  const code = typeof query.code === 'string' ? query.code : '';
  const proof = typeof query.proof === 'string' ? query.proof : '';
  let valid = false;
  try { valid = verifyMetaDeletionReceipt(code, proof); } catch { /* Configuration failure is not a valid receipt. */ }
  if (!valid) return res.status(404).send(page('Request not found', 'This deletion confirmation link is invalid or incomplete.'));
  return res.status(200).send(page('Deletion complete', 'The Instagram account connection data and its scheduled Instagram publishing jobs were deleted from this Banana Studio workspace. Generated media stored in the workspace is separate and remains available.', code));
}
