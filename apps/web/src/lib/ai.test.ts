import { beforeEach, describe, expect, it } from "vitest";
import { aiChoice, aiHeaders, aiReady, forgetAi, goToAi, saveAiChoice } from "./ai";

const GEMINI = { provider: "google", model: "gemini-flash-latest", key: "AIza-mine", think: true } as const;

beforeEach(() => localStorage.clear());

describe("which AI looks", () => {
  it("is the server's own until you pick one, and then nothing is said about it", () => {
    expect(aiChoice()).toEqual({ provider: "local", model: "", think: false });
    expect(aiHeaders()).toEqual({});
  });

  it("goes along with a request, with the key only for the company it belongs to", () => {
    saveAiChoice(GEMINI);
    expect(aiHeaders()).toEqual({ "X-AI-Provider": "google", "X-AI-Model": "gemini-flash-latest", "X-AI-Think": "1", "X-AI-Key": "AIza-mine" });
    saveAiChoice({ provider: "local", model: "gemma4:e4b", think: false });
    expect(aiHeaders()).toEqual({ "X-AI-Provider": "local", "X-AI-Model": "gemma4:e4b", "X-AI-Think": "0" });
  });

  it("isn't ready without a key and a model, and sends nothing half done", () => {
    for (const half of [{ ...GEMINI, key: undefined }, { ...GEMINI, model: "" }]) {
      saveAiChoice(half);
      expect(aiReady(aiChoice())).toBe(false);
      expect(aiHeaders()).toEqual({});
    }
  });

  it("remembers a key while you're elsewhere, until you say forget it", () => {
    saveAiChoice(GEMINI);
    goToAi("local");
    expect(aiHeaders()).toEqual({});
    goToAi("google");
    expect(aiChoice()).toEqual(GEMINI);
    forgetAi("google");
    expect(aiChoice().provider).toBe("local");
    expect(JSON.stringify(localStorage)).not.toContain("AIza-mine");
    goToAi("google");
    expect(aiReady(aiChoice())).toBe(false);
  });

  it("starts over when what it finds makes no sense", () => {
    for (const odd of ["{", "null", '"x"', '{"at":"nobody","picks":{}}', '{"at":"google"}']) {
      localStorage.setItem("smileos.ai", odd);
      expect(aiChoice()).toEqual({ provider: "local", model: "", think: false });
    }
  });
});
