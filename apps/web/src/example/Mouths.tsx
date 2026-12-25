import { MOUTHS, photoOf } from ".";

/** Instead of a photo of your own: three people that we made up. */
export function Mouths({ chosen, onChoose }: { chosen?: string; onChoose: (photo: { file: File; url: string }) => void }) {
  return (
    <fieldset className="mouths">
      <legend className="sr-only">Whose smile?</legend>
      {MOUTHS.map(({ name, title }) => {
        const url = photoOf(name)!;
        return (
          <label key={name} className="choice">
            {/* server.ts knows the photos and goes by the name, so the file can be empty. */}
            <input type="radio" name="mouth" checked={chosen === url} onChange={() => onChoose({ file: new File([], `${name}.webp`), url })} />
            <img src={url} alt="" width={1280} height={960} />
            <strong>{title}</strong>
          </label>
        );
      })}
    </fieldset>
  );
}
