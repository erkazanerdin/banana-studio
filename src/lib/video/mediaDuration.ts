const readMediaDuration = (url: string, kind: 'video' | 'audio'): Promise<number | undefined> => {
  return new Promise(resolve => {
    const media = document.createElement(kind);
    let settled = false;
    let timeout = 0;
    const finish = (duration?: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      media.onloadedmetadata = null;
      media.onerror = null;
      media.removeAttribute('src');
      media.load();
      resolve(duration);
    };
    timeout = window.setTimeout(() => finish(), 5000);
    media.preload = 'metadata';
    media.onloadedmetadata = () => finish(
      Number.isFinite(media.duration) && media.duration > 0 ? media.duration : undefined
    );
    media.onerror = () => finish();
    media.src = url;
  });
};

export const readVideoDuration = (url: string): Promise<number | undefined> => readMediaDuration(url, 'video');
export const readAudioDuration = (url: string): Promise<number | undefined> => readMediaDuration(url, 'audio');

// A saved Video Edit result has no length of its own (-1 = source length), so measure it like an uploaded file.
export const galleryVideoDuration = async (media: { url: string; videoOutputDuration?: number; videoDuration?: number }): Promise<number | undefined> => {
  const known = media.videoOutputDuration != null && media.videoOutputDuration > 0 ? media.videoOutputDuration : media.videoDuration;
  return known && known > 0 ? known : readVideoDuration(media.url);
};
