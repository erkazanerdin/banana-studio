/**
 * Re-encodes a Reel into a predictable MP4/H.264 file before it enters the
 * publishing queue. Provider files can be valid MP4s while still using a
 * codec/profile/bitrate Instagram's remote processor rejects.
 */
export async function normalizeInstagramReel(source: Blob, onProgress?: (percent: number) => void): Promise<Blob> {
  const { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(source), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('The selected file has no readable video track.');
    const duration = await input.computeDuration();
    if (!Number.isFinite(duration) || duration < 3 || duration > 900) {
      throw new Error('Instagram Reels must be between 3 seconds and 15 minutes.');
    }

    const sourceWidth = await video.getDisplayWidth();
    const sourceHeight = await video.getDisplayHeight();
    if (!sourceWidth || !sourceHeight) throw new Error('The Reel video dimensions could not be read.');
    const scale = Math.min(1, 1080 / sourceWidth, 1920 / sourceHeight);
    const width = Math.max(2, Math.floor(sourceWidth * scale / 2) * 2);
    const height = Math.max(2, Math.floor(sourceHeight * scale / 2) * 2);
    const audio = await input.getPrimaryAudioTrack();
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const conversion = await Conversion.init({
      input,
      output,
      tracks: 'primary',
      copy: false,
      showWarnings: false,
      video: { codec: 'avc', width, height, fit: 'contain', frameRate: 30, bitrate: 5_000_000, forceTranscode: true },
      audio: audio
        ? { codec: 'aac', sampleRate: 48_000, numberOfChannels: 2, bitrate: 128_000, forceTranscode: true }
        : { discard: true },
    });
    if (!conversion.isValid) throw new Error('This browser cannot prepare the selected video for Instagram.');
    conversion.onProgress = progress => onProgress?.(Math.max(0, Math.min(99, Math.round(progress * 100))));
    await conversion.execute();
    const bytes = target.buffer;
    if (!bytes?.byteLength) throw new Error('Instagram-ready video could not be created.');
    onProgress?.(100);
    return new Blob([bytes], { type: 'video/mp4' });
  } finally {
    input.dispose();
  }
}

/** Detect whether a Reel contains original audio before attaching library music. */
export async function hasInstagramReelAudio(source: Blob): Promise<boolean> {
  const { ALL_FORMATS, BlobSource, Input } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(source), formats: ALL_FORMATS });
  try {
    return Boolean(await input.getPrimaryAudioTrack());
  } finally {
    input.dispose();
  }
}
