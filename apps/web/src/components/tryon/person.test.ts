import { expect, it, vi } from "vitest";
import { meet } from "./person";

const findFace = vi.fn();
vi.mock("@/tryon/finder", () => ({ getReady: async () => {}, findFace: (photo: unknown) => findFace(photo) }));

const photo = () => Promise.resolve(document.createElement("canvas"));

it("says so when a phone gives up half way, instead of looking forever", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  findFace.mockRejectedValue(new RangeError("Array buffer allocation failed"));
  expect(await meet(photo())).toBe("failed");
});

it("says what's wrong with a photo", async () => {
  expect(await meet(Promise.resolve(null))).toBe("broken");
  findFace.mockResolvedValue(null);
  expect(await meet(photo())).toBe("no-face");
  findFace.mockResolvedValue({ photo: await photo(), face: { lips: [], scale: 1, turn: [0, 0, 1, 0, 1, 0, -1, 0, 0.5] } });
  expect(await meet(photo())).toBe("turned");
});
