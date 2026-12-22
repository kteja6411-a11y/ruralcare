export const CONTROLLED_SCHEDULE_CLASSES = new Set(['X', 'NARCOTIC', 'PSYCHOTROPIC']);

export function isControlledScheduleClass(scheduleClass: string): boolean {
  return CONTROLLED_SCHEDULE_CLASSES.has(scheduleClass.toUpperCase());
}

export function detectAllowedFileMagic(
  buffer: Buffer,
  declaredMime: string
): { mimeType: 'image/jpeg' | 'image/png' | 'application/pdf'; ext: string } | null {
  if (buffer.length < 5) return null;

  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (isJpeg && declaredMime === 'image/jpeg') {
    return { mimeType: 'image/jpeg', ext: '.jpg' };
  }

  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  if (isPng && declaredMime === 'image/png') {
    return { mimeType: 'image/png', ext: '.png' };
  }

  const isPdf = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (isPdf && declaredMime === 'application/pdf') {
    return { mimeType: 'application/pdf', ext: '.pdf' };
  }

  return null;
}
