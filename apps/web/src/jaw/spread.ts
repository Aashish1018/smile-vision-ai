export interface Spot {
  x: number;
  y: number;
}

/** Pushes spots that sit closer than `gap` apart, sideways along the line between them. Changes them in place. */
export function spread<T extends Spot>(spots: T[], gap: number): T[] {
  for (let pass = 0; pass < 12; pass++) {
    let moved = false;
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++) {
        const [a, b] = [spots[i], spots[j]];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d >= gap - 0.01) continue;
        if (d < 0.01) [dx, dy] = [1, 0]; // exactly on top of each other: side by side
        const push = (gap - d) / 2 / (Math.hypot(dx, dy) || 1);
        a.x -= dx * push;
        a.y -= dy * push;
        b.x += dx * push;
        b.y += dy * push;
        moved = true;
      }
    if (!moved) break;
  }
  return spots;
}
