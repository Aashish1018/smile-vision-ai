import { Fragment } from "react";
import { ApiImage } from "@/components/ApiImage";
import { formatDay } from "@/lib/labels";
import { changes, type Scored } from "./trend";

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : "0");

/** The last two scored scans next to each other: both photos, and how far each part of the score moved. */
export function Changes({ now, before }: { now: Scored; before: Scored }) {
  return (
    <>
      <div className="mt-8 grid grid-cols-2 gap-3">
        {[before, now].map((scan) => (
          <figure key={scan.id} className="relative overflow-hidden rounded-[1.75rem]">
            <ApiImage path={`/api/scans/${scan.id}/image/original`} alt={`Photo of ${formatDay(scan.created_at)}`} className="aspect-[4/3] w-full" />
            <figcaption className="photo-day">{formatDay(scan.created_at)}</figcaption>
          </figure>
        ))}
      </div>
      <table className="changes">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Part of the score</span>
            </th>
            <th scope="col">
              <i className="then" /> {formatDay(before.created_at)}
            </th>
            <th scope="col">
              <i /> {formatDay(now.created_at)}
            </th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {changes(now, before).map((part) => (
            <Fragment key={part.name}>
              <tr>
                <th scope="row">{part.name}</th>
                <td>{part.before}</td>
                <td>{part.now}</td>
                <td>{signed(part.by)}</td>
              </tr>
              <tr aria-hidden="true">
                <td colSpan={4}>
                  <div className="moved">
                    <span style={{ left: `${Math.min(part.before, part.now) * 10}%`, width: `${Math.abs(part.by) * 10}%` }} />
                    <i className="then" style={{ left: `${part.before * 10}%` }} />
                    <i style={{ left: `${part.now * 10}%` }} />
                  </div>
                </td>
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </>
  );
}
