import { beforeEach, expect, it, vi } from "vitest";
import { meet } from "./person";

const [getReady, findTeeth] = [vi.fn(), vi.fn()];
vi.mock("@/teeth", () => ({ getReady: () => getReady(), findTeeth: (photo: unknown) => findTeeth(photo) }));
beforeEach(() => {
  vi.clearAllMocks();
  getReady.mockResolvedValue(undefined);
  findTeeth.mockResolvedValue([]);
});

const photo = () => Promise.resolve(document.createElement("canvas"));

it("says so when a phone gives up half way, instead of looking forever", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  findTeeth.mockRejectedValue(new RangeError("Array buffer allocation failed"));
  expect(await meet(photo())).toBe("failed");
});

it("says what's wrong with a photo", async () => {
  expect(await meet(Promise.resolve(null))).toBe("broken");
  expect(await meet(photo())).toBe("no-teeth");
});

it("says so when what finds the teeth doesn't load", async () => {
  getReady.mockRejectedValue(new Error("offline"));
  expect(await meet(photo())).toBe("offline");
  expect(findTeeth).not.toHaveBeenCalled();
});
