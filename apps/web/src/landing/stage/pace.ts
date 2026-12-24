/** Shares of the sharpest picture worth drawing on a screen. */
export const LEVELS = [1, 0.82, 0.66, 0.5];

export const newPace = () => ({
  /** Index into LEVELS. */
  level: 0,
  softest: LEVELS.length - 1,
  slow: 0,
  fast: 0,
  crawl: 0,
  /** Frame rate just before the last softening, until it's clear whether that helped. */
  before: 0,
  retries: 2,
});

/**
 * Called once a second with the frame rate. Too slow makes the picture softer, room to spare makes it
 * sharp again. Returns false when even that isn't enough and live 3D should give way to still pictures.
 */
export function keepPace(p: ReturnType<typeof newPace>, fps: number): boolean {
  const go = (level: number) => {
    p.level = level;
    p.slow = p.fast = 0;
  };
  p.crawl = fps < 14 ? p.crawl + 1 : 0;
  p.slow = fps < 42 ? p.slow + 1 : 0;
  p.fast = fps > 57 ? p.fast + 1 : 0;
  if (p.before && fps < p.before * 1.1) {
    // Fewer pixels didn't help, so they aren't the problem: a battery saver's 30 fps, say. Sharp again, for good.
    p.before = 0;
    p.softest = p.level - 1;
    go(p.softest);
  } else if (p.level < p.softest && (p.slow >= 2 || p.crawl)) {
    p.before = fps;
    go(p.level + 1);
  } else {
    p.before = 0;
    if (p.level > 0 && p.fast >= 8 && p.retries-- > 0) go(p.level - 1);
  }
  return p.crawl < 5;
}
