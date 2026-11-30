import sharp from 'sharp';
import { providerImageData } from './providerMedia.js';

// Require an explicit resize-only request. Creative edits stay with the provider.
export function isStoryResizeOnly(prompt: string, referenceCount: number): boolean {
  const text = prompt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
  return referenceCount === 1 && /instagram|inst[a]?gram/.test(text)
    && /hikaye|story|stories/.test(text)
    && /sadece|yalnizca|only/.test(text)
    && /boyut|olcu|resize|dimensions/.test(text)
    && /oynamadan|degistirmeden|without (?:changing|altering)|unchanged/.test(text);
}

export async function resizeStoryImage(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: 40_000_000 }).rotate()
    .resize(1080, 1920, { fit: 'contain', background: '#ffffff' })
    .png().toBuffer();
}

export async function createStoryResize(db: unknown, reference: string): Promise<Response> {
  const data = await providerImageData(db, reference);
  const bytes = await resizeStoryImage(Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'));
  return Response.json({ data: [{ b64_json: bytes.toString('base64'), media_type: 'image/png' }],
    output_format: 'png', size: '1080x1920', usage: { cost: 0 }, operation: 'story_resize' });
}
