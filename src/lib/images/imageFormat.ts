import type { AspectRatio } from '../../types.js';

const FORMAT_GUIDANCE: Record<AspectRatio, string> = {
  '1:1': 'Create a true square composition for an Instagram square feed post. Keep the subject and any requested copy comfortably within the frame.',
  '4:5': 'Create a true 4:5 portrait composition for an Instagram feed post. Use the taller feed layout and keep important subjects and any requested copy clear of the extreme top and bottom edges.',
  '3:4': 'Create a true 3:4 portrait composition. Arrange the subject and any requested copy deliberately for this vertical canvas.',
  '4:3': 'Create a true 4:3 landscape composition. Arrange the subject and any requested copy deliberately for this horizontal canvas.',
  '9:16': 'Create a true full-screen 9:16 vertical composition for Instagram Reels or Stories. Keep the main subject and any requested copy in the central safe area, leave the top and bottom clear for platform controls, and do not draw a fake app interface.',
  '16:9': 'Create a true 16:9 landscape composition for YouTube or other widescreen content. Keep the main subject and any requested copy clear at thumbnail scale.',
};

/** Internal composition guidance; it is sent to the image model but never shown as user-authored prompt text. */
export const getImageFormatGuidance = (size: string): string => {
  if (!size || size === 'auto') return '';
  const ratioMatch = size.match(/^(1:1|4:5|3:4|4:3|9:16|16:9)$/);
  if (ratioMatch) return FORMAT_GUIDANCE[ratioMatch[1] as AspectRatio];
  const dimensions = size.match(/^(\d+)x(\d+)$/);
  if (!dimensions) return '';
  const ratio = Number(dimensions[1]) / Number(dimensions[2]);
  const known: AspectRatio[] = ['1:1', '4:5', '3:4', '4:3', '9:16', '16:9'];
  const closest = known
    .map(value => ({ value, distance: Math.abs(Number(value.split(':')[0]) / Number(value.split(':')[1]) - ratio) }))
    .sort((a, b) => a.distance - b.distance)[0];
  return closest.distance <= 0.015 ? FORMAT_GUIDANCE[closest.value] : '';
};
