import { percent, type Share } from "./words";

/** Parts of a whole, one under the other on the same scale. The jaw shows the same as columns. */
export function Bars({ shares, all }: { shares: Share[]; all: number }) {
  return (
    <ul className="bars">
      {shares.map(({ name, n }) => (
        <li key={name}>
          <span>{name}</span>
          <strong>{n}</strong>
          <span className="bar" title={`${percent(n, all)}%`}>
            <i style={{ width: `${(n / all) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
