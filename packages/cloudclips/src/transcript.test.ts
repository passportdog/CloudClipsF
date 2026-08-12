import { describe, expect, it } from "vitest";
import { parseTranscript, tokenize, type TranscriptWord } from "./transcript.js";

const WORDS: TranscriptWord[] = [
  { text: "Every", start: 0.64, end: 0.93 },
  { text: "good", start: 1.04, end: 1.12 },
  { text: "short", start: 1.28, end: 1.49 },
  { text: "took", start: 3.8, end: 3.9 },
  { text: "six", start: 3.94, end: 4.1 },
  { text: "hours.", start: 4.16, end: 4.6 },
];

describe("transcript", () => {
  it("sorts words and reports the spoken span", () => {
    const t = parseTranscript([...WORDS].reverse());
    expect(t.words[0]?.text).toBe("Every");
    expect(t.duration).toBeCloseTo(3.96, 5);
  });

  it("returns the words overlapping a window", () => {
    const t = parseTranscript(WORDS);
    expect(t.wordsBetween(3.85, 4.2).map((w) => w.text)).toEqual(["took", "six", "hours."]);
  });

  it("grounds a token regardless of case and punctuation", () => {
    const t = parseTranscript(WORDS);
    expect(t.hasToken("HOURS")).toBe(true);
    expect(t.hasToken("hours,")).toBe(true);
    expect(t.hasToken("minutes")).toBe(false);
  });

  it("grounds recorded allowed terms", () => {
    const t = parseTranscript(WORDS, { allowedTerms: ["CloudClips"] });
    expect(t.hasToken("cloudclips")).toBe(true);
  });

  it("normalises numbers before comparing them", () => {
    const t = parseTranscript([{ text: "6,000", start: 0, end: 1 }]);
    expect(t.hasNumber("6000")).toBe(true);
    expect(t.hasNumber("6000.0")).toBe(true);
    expect(t.hasNumber("600")).toBe(false);
  });

  it("tokenizes on punctuation, keeping digits and dropping a trailing percent", () => {
    expect(tokenize("It's 72% — really.")).toEqual(["it's", "72", "really"]);
  });
});
