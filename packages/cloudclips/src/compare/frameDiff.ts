/**
 * Frame comparison — the evidence tool for two claims this sprint has to make:
 * "the serialized composition renders identically to the original" (Gate 0) and
 * "preview and export materially match" (exit criteria).
 *
 * Both sides are decoded to raw RGB through ffmpeg, so a browser PNG and an MP4
 * frame are directly comparable. No image library, no format guessing.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

export interface FrameDiff {
  readonly at: number;
  readonly width: number;
  readonly height: number;
  /** Mean absolute per-channel difference, 0-255. */
  readonly meanAbsDiff: number;
  /** Largest per-channel difference seen, 0-255. */
  readonly maxAbsDiff: number;
  /** Fraction of pixels differing by more than `tolerance` on any channel. */
  readonly differingPixelRatio: number;
  /** Peak signal-to-noise ratio in dB; Infinity when the frames are identical. */
  readonly psnr: number;
}

export interface FrameDiffOptions {
  /** Per-channel difference below which a pixel counts as unchanged. Default 2. */
  readonly tolerance?: number;
  /** Decode both sides at this size. Defaults to the first source's size. */
  readonly width?: number;
  readonly height?: number;
  readonly ffmpegPath?: string;
}

function ffmpegBinary(opts: FrameDiffOptions): string {
  return opts.ffmpegPath ?? process.env["HYPERFRAMES_FFMPEG_PATH"] ?? "ffmpeg";
}

/** Decode one frame to a raw RGB24 buffer. Works for video files and stills. */
// Thin adapter over an ffmpeg subprocess: the branches shape arguments and
// report decode failures, and are exercised by the loop and Gate 0 harnesses.
// fallow-ignore-next-line complexity
export async function extractRawFrame(
  source: string,
  atSeconds: number,
  opts: FrameDiffOptions = {},
): Promise<{ data: Buffer; width: number; height: number }> {
  const { width, height } = await probeSize(source, opts);
  const targetW = opts.width ?? width;
  const targetH = opts.height ?? height;

  const isStill = /\.(png|jpe?g|webp|bmp)$/i.test(source);
  const args = isStill
    ? ["-loglevel", "error", "-i", source]
    : ["-loglevel", "error", "-ss", String(atSeconds), "-i", source];

  const { stdout } = await exec(
    ffmpegBinary(opts),
    [
      ...args,
      "-frames:v",
      "1",
      "-vf",
      `scale=${targetW}:${targetH}:flags=bicubic`,
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "-",
    ],
    { maxBuffer: 512 * 1024 * 1024, encoding: "buffer" },
  );

  const data = stdout as unknown as Buffer;
  const expected = targetW * targetH * 3;
  if (data.length < expected) {
    throw new Error(
      `decoded ${data.length} bytes from ${source} at ${atSeconds}s, expected ${expected}`,
    );
  }
  return { data: data.subarray(0, expected), width: targetW, height: targetH };
}

// Thin adapter over an ffmpeg subprocess: the branches shape arguments and
// report decode failures, and are exercised by the loop and Gate 0 harnesses.
// fallow-ignore-next-line complexity
async function probeSize(
  source: string,
  opts: FrameDiffOptions,
): Promise<{ width: number; height: number }> {
  const probe = (opts.ffmpegPath ?? process.env["HYPERFRAMES_FFPROBE_PATH"] ?? "ffprobe").replace(
    /ffmpeg$/,
    "ffprobe",
  );
  const { stdout } = await exec(probe, [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height",
    "-of",
    "csv=p=0:s=x",
    source,
  ]);
  const [w, h] = String(stdout).trim().split("x");
  const width = Number(w);
  const height = Number(h);
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    throw new Error(`could not probe dimensions of ${source}`);
  }
  return { width, height };
}

/** Compare one frame from each source at the same timeline position. */
export async function diffFrameAt(
  a: string,
  b: string,
  atSeconds: number,
  opts: FrameDiffOptions = {},
): Promise<FrameDiff> {
  const left = await extractRawFrame(a, atSeconds, opts);
  const right = await extractRawFrame(b, atSeconds, {
    ...opts,
    width: left.width,
    height: left.height,
  });
  return compareBuffers(left.data, right.data, left.width, left.height, atSeconds, opts);
}

/**
 * Per-pixel, per-channel comparison. Exported so the arithmetic can be tested
 * directly — the surrounding ffmpeg plumbing cannot be, but this can.
 */
export function compareBuffers(
  a: Buffer,
  b: Buffer,
  width: number,
  height: number,
  at: number,
  opts: FrameDiffOptions = {},
): FrameDiff {
  const tolerance = opts.tolerance ?? 2;
  const pixels = width * height;
  let sumAbs = 0;
  let sumSq = 0;
  let maxAbs = 0;
  let differing = 0;

  for (let p = 0; p < pixels; p++) {
    const i = p * 3;
    let pixelMax = 0;
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(a[i + c]! - b[i + c]!);
      sumAbs += d;
      sumSq += d * d;
      if (d > pixelMax) pixelMax = d;
    }
    if (pixelMax > maxAbs) maxAbs = pixelMax;
    if (pixelMax > tolerance) differing++;
  }

  const samples = pixels * 3;
  const mse = sumSq / samples;
  return {
    at,
    width,
    height,
    meanAbsDiff: sumAbs / samples,
    maxAbsDiff: maxAbs,
    differingPixelRatio: differing / pixels,
    psnr: mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse),
  };
}

export interface ComparisonVerdict {
  readonly frames: readonly FrameDiff[];
  /** True when every sampled frame is within the pass thresholds. */
  readonly identical: boolean;
  readonly worstPsnr: number;
  readonly worstDifferingPixelRatio: number;
}

export interface ComparisonThresholds {
  /** Minimum acceptable PSNR per frame. Default 45 dB (visually identical). */
  readonly minPsnr?: number;
  /** Maximum fraction of pixels allowed to differ. Default 0.001. */
  readonly maxDifferingPixelRatio?: number;
}

/** Compare two sources at a set of timestamps and apply pass thresholds. */
// Thin adapter over an ffmpeg subprocess: the branches shape arguments and
// report decode failures, and are exercised by the loop and Gate 0 harnesses.
// fallow-ignore-next-line complexity
export async function compareAtTimestamps(
  a: string,
  b: string,
  timestamps: readonly number[],
  opts: FrameDiffOptions & ComparisonThresholds = {},
): Promise<ComparisonVerdict> {
  const minPsnr = opts.minPsnr ?? 45;
  const maxRatio = opts.maxDifferingPixelRatio ?? 0.001;

  const frames: FrameDiff[] = [];
  for (const at of timestamps) frames.push(await diffFrameAt(a, b, at, opts));

  const worstPsnr = frames.reduce((m, f) => Math.min(m, f.psnr), Infinity);
  const worstRatio = frames.reduce((m, f) => Math.max(m, f.differingPixelRatio), 0);
  return {
    frames,
    identical: worstPsnr >= minPsnr && worstRatio <= maxRatio,
    worstPsnr,
    worstDifferingPixelRatio: worstRatio,
  };
}
