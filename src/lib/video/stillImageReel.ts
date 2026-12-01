const WIDTH = 1080;
const HEIGHT = 1920;
const FRAME_RATE = 30;

export type StillImageReelDuration = 5 | 10 | 15;

/** Builds a silent, full-frame MP4 from a still image without calling an AI provider. */
export async function createStillImageReel(
  imageUrl: string,
  duration: StillImageReelDuration,
  onProgress?: (progress: number) => void,
): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof VideoEncoder === 'undefined') {
    throw new Error('This browser does not support local MP4 creation. Open Atomic Studio in a recent Chrome, Edge, or Safari version.');
  }

  const response = await fetch(imageUrl);
  if (!response.ok) throw new Error(`The source image could not be read (${response.status}).`);
  const image = await createImageBitmap(await response.blob());
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) {
    image.close();
    throw new Error('A canvas could not be created for the Reel.');
  }

  // Preserve every source pixel: fit the full image inside a 9:16 canvas and
  // use a neutral background for any unused space rather than cropping it.
  context.fillStyle = '#111318';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  const scale = Math.min(WIDTH / image.width, HEIGHT / image.height);
  const drawWidth = Math.round(image.width * scale);
  const drawHeight = Math.round(image.height * scale);
  context.drawImage(image, Math.round((WIDTH - drawWidth) / 2), Math.round((HEIGHT - drawHeight) / 2), drawWidth, drawHeight);
  image.close();

  onProgress?.(8);
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, getEncodableVideoCodecs } = await import('mediabunny');
  const quality = new Quality({ bitrate: 2_500_000 });
  const supported = await getEncodableVideoCodecs(['avc'], { width: WIDTH, height: HEIGHT, frameRate: FRAME_RATE, quality });
  if (!supported.includes('avc')) {
    throw new Error('This browser cannot encode H.264 MP4 locally. Try the latest Chrome, Edge, or Safari.');
  }

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const source = new CanvasSource(canvas, { codec: 'avc', quality, keyFrameInterval: 1 });
  output.addVideoTrack(source, { frameRate: FRAME_RATE });
  await output.start();

  const frameCount = duration * FRAME_RATE;
  try {
    for (let frame = 0; frame < frameCount; frame++) {
      await source.add(frame / FRAME_RATE, 1 / FRAME_RATE, { keyFrame: frame === 0 });
      if (frame % 15 === 0) onProgress?.(8 + Math.round((frame / frameCount) * 84));
    }
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => undefined);
    throw error;
  }

  if (!target.buffer?.byteLength) throw new Error('The browser did not produce an MP4 file.');
  onProgress?.(100);
  return new Blob([target.buffer], { type: 'video/mp4' });
}
