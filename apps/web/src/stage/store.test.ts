import { afterEach, describe, expect, it } from "vitest";
import { actOf, clearStage, letGo, pick, setStage, useStage } from "./store";

const scrollTo = (y: number) => Object.defineProperty(window, "scrollY", { value: y, configurable: true });

afterEach(() => {
  clearStage();
  scrollTo(0);
});

describe("a pressed note", () => {
  it("shows on the jaw even when another part of the page is in the middle", () => {
    setStage({ act: "smile" });
    pick(2);
    expect(actOf(useStage.getState())).toBe("map");
    pick(null);
    expect(actOf(useStage.getState())).toBe("smile");
  });

  it("stays while you're near it and lets go once you scroll on", () => {
    scrollTo(300);
    pick(1);
    setStage({ act: "smile" });
    scrollTo(400);
    letGo();
    expect(useStage.getState().picked).toBe(1);
    scrollTo(700);
    letGo();
    expect(useStage.getState().picked).toBeNull();
  });
});
