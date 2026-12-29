/** Lowercase, without accents: how the hardware browser compares text. */
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
