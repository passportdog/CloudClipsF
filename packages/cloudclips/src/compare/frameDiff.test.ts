import { describe, expect, it } from "vitest";
import { compareBuffers } from "./frameDiff.js";

/** A w×h RGB24 buffer filled with one colour. */
function solid(width: number, height: number, r: number, g: number, b: number): Buffer {
  const buf = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    buf[i * 3] = r;
    buf[i * 3 + 1] = g;
    buf[i * 3 + 2] = b;
  }
  return buf;
}

describe("frame comparison", () => {
  it("reports identical frames as infinite PSNR with nothing differing", () => {
    const a = solid(4, 4, 120, 130, 140);
    const d = compareBuffers(a, solid(4, 4, 120, 130, 140), 4, 4, 1);
    expect(d.psnr).toBe(Infinity);
    expect(d.meanAbsDiff).toBe(0);
    expect(d.maxAbsDiff).toBe(0);
    expect(d.differingPixelRatio).toBe(0);
  });

  it("measures a uniform offset on every channel", () => {
    const d = compareBuffers(solid(2, 2, 100, 100, 100), solid(2, 2, 110, 110, 110), 2, 2, 0);
    expect(d.meanAbsDiff).toBe(10);
    expect(d.maxAbsDiff).toBe(10);
    expect(d.differingPixelRatio).toBe(1);
    expect(d.psnr).toBeCloseTo(28.13, 1);
  });

  it("treats a difference within tolerance as unchanged", () => {
    const d = compareBuffers(solid(2, 2, 100, 100, 100), solid(2, 2, 102, 102, 102), 2, 2, 0);
    expect(d.maxAbsDiff).toBe(2);
    expect(d.differingPixelRatio).toBe(0);
  });

  it("counts only the pixels that actually differ", () => {
    const a = solid(2, 2, 0, 0, 0);
    const b = solid(2, 2, 0, 0, 0);
    b[0] = 255; // one channel of one pixel
    const d = compareBuffers(a, b, 2, 2, 0);
    expect(d.differingPixelRatio).toBe(0.25);
    expect(d.maxAbsDiff).toBe(255);
  });

  it("reports the worst channel, not the average, as maxAbsDiff", () => {
    const d = compareBuffers(solid(1, 1, 10, 10, 10), solid(1, 1, 10, 10, 200), 1, 1, 0);
    expect(d.maxAbsDiff).toBe(190);
  });
});
