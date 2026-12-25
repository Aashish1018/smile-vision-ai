import { afterEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Observation, Scan } from "@/lib/api";
import { clearStage, useStage } from "@/stage/store";
import { NoteList } from "./NoteList";
import { standing, toNotes } from "./notes";
import { ScoreCard } from "./ScoreCard";
import { Standing } from "./Standing";
import { Verdict } from "./Verdict";

const seen = (o: Partial<Observation>): Observation => ({
  category: "discoloration", severity: "mild", confidence: 0.72, location: "upper front teeth", evidence: "Yellow tint.", teeth: [11, 21], measured: false, ...o,
});

function scanWith(observations: Observation[], over: Partial<Scan> = {}): Scan {
  return {
    id: "s1", clinic: "andheri", created_at: "2026-11-19T10:00:00Z", preview_available: false, plan: null, share_token: null,
    findings: { image_quality: "good", teeth_visible: true, quality_issues: [], summary: "A little yellow.", observations },
    triage: { level: "routine", reasons: [] },
    scores: null, deductions: [], ...over,
  } as Scan;
}

afterEach(clearStage);

describe("Verdict", () => {
  it("starts with what stood out most", () => {
    render(<Verdict scan={scanWith([seen({}), seen({ category: "spacing" })])} />);
    expect(screen.getByRole("heading", { level: 1, name: "Discoloration, and one more note" })).toBeInTheDocument();
    expect(screen.getByText(/not a diagnosis/)).toBeInTheDocument();
  });

  it("puts the reasons first when a dentist should look", () => {
    render(<Verdict scan={scanWith([], { triage: { level: "see_dentist", reasons: ["Possible soft-tissue change (tongue)."] } })} />);
    expect(screen.getByRole("heading", { level: 1, name: "See a dentist first" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Possible soft-tissue change (tongue)");
  });

  it("asks for another photo instead of summing up a bad one", () => {
    render(<Verdict scan={scanWith([], { triage: { level: "retake", reasons: ["Too dark"] } })} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Too dark");
    expect(screen.queryByText(/A little yellow/)).not.toBeInTheDocument();
  });

  it("never sounds like good news when nobody has looked", () => {
    const unseen: Partial<Scan> = { triage: { level: "unseen", reasons: ["Nobody has looked at the gums, the colour or for spots yet."] } };
    const { container } = render(<Verdict scan={scanWith([], { ...unseen, findings: { ...scanWith([]).findings, summary: "" } })} />);
    expect(screen.getByRole("heading", { level: 1, name: "The AI didn't answer" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Nobody has looked at the gums, the colour or for spots yet");
    expect(container).not.toHaveTextContent(/nothing|urgent|keep brushing/i);
  });
});

describe("NoteList", () => {
  const observations = [seen({}), seen({ category: "soft_tissue_lesion", location: "side of the tongue", teeth: [] })];

  it("shows a note on the jaw when it's pressed, and puts it back when it's pressed again", async () => {
    render(<NoteList notes={toNotes({ ...scanWith(observations).findings })} observations={observations} />);
    const note = screen.getByRole("button", { name: /Discoloration/ });
    expect(note).toHaveTextContent("72% sure");
    await userEvent.click(note);
    expect(useStage.getState().picked).toBe(1);
    expect(note).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(note);
    expect(useStage.getState().picked).toBeNull();
  });

  it("says that something was measured, not how sure a model is", () => {
    const canine = seen({ category: "misalignment", confidence: 0.9, location: "upper right canine (13)", teeth: [13], measured: true });
    render(<NoteList notes={toNotes(scanWith([canine]).findings)} observations={[canine]} />);
    expect(screen.getByRole("button", { name: /Crooked teeth/ })).toHaveTextContent("measured");
    expect(screen.queryByText(/% sure/)).not.toBeInTheDocument();
  });

  it("says so when the tooth map has no place for a note", () => {
    render(<NoteList notes={toNotes({ ...scanWith(observations).findings })} observations={observations} />);
    const tongue = screen.getByRole("button", { name: /A spot to show a dentist/ });
    expect(tongue).toBeDisabled();
    expect(tongue).toHaveTextContent("not on the tooth map");
  });
});

describe("Standing", () => {
  const tooth = (fdi: number | null) => ({ fdi, line: [[0.1, 0.1], [0.2, 0.1], [0.2, 0.3]] as [number, number][] });
  const teeth = { teeth: [13, 12, 11, 21, null].map(tooth), rows: [{ row: "upper" as const, uneven: 5, off: [13] }], facts: [] };
  const photo = { url: "blob:photo", failed: false } as Parameters<typeof Standing>[0]["photo"];
  const lit = (container: HTMLElement) => [...container.querySelectorAll("polygon")].map((p) => p.hasAttribute("data-lit"));

  it("marks the teeth that are out of line, or those of the note that you picked", async () => {
    const crooked = seen({ category: "misalignment", teeth: [13], measured: true });
    const scan = scanWith([crooked, seen({ teeth: [11, 21] })], { teeth });
    const { container } = render(<Standing scan={scan} photo={photo} />);
    const img = screen.getByRole("img", { name: /every tooth that we found/ });
    Object.defineProperties(img, { naturalWidth: { value: 200 }, naturalHeight: { value: 100 } });
    fireEvent.load(img);
    expect(lit(container)).toEqual([true, false, false, false, false]);
    act(() => useStage.setState({ picked: 2 }));
    expect(lit(container)).toEqual([false, false, true, true, false]);
  });

  it("has nothing to show for a photo with hardly any teeth", () => {
    expect(standing(scanWith([], { teeth }))).toBe(true);
    expect(standing(scanWith([], { teeth: { ...teeth, teeth: teeth.teeth.slice(0, 3) } }))).toBe(false);
    expect(standing(scanWith([]))).toBe(false);
  });
});

describe("ScoreCard", () => {
  it("lists which note took which points, and they add up to the score", () => {
    const observations = [seen({}), seen({ category: "crowding" })];
    const scan = scanWith(observations, {
      scores: { color: 88, alignment: 90, spacing: 100, tooth_integrity: 100, gum_health: 100, overall: 95 },
      deductions: [
        { dimension: "color", observation: 0, points: 12 },
        { dimension: "alignment", observation: 1, points: 10 },
      ],
    });
    render(<ScoreCard scan={scan} notes={toNotes(scan.findings)} />);
    expect(screen.getByText("Note 1, discoloration: 12 off")).toBeInTheDocument();
    expect(screen.getByText("Note 2, crowded teeth: 10 off")).toBeInTheDocument();
    expect(screen.getAllByText("Full marks")).toHaveLength(3);
  });
});
