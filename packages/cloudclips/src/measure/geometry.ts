/**
 * Browser geometry measurement.
 *
 * Four of the spike's discovered failures are geometric — type rendered at half
 * the directed size, text pushed outside the portrait safe area, the stack
 * recipe shrinking a 9:16 source into a floating column, and overlays whose
 * contrast depends on what the footage is doing underneath. None of them can be
 * decided from HTML source: they need computed styles and laid-out boxes.
 *
 * This is integration glue, not a second renderer. The page is the composition
 * served as-is, with HyperFrames' own runtime injected (`getHyperframeRuntimeScript`
 * — the same artifact the bundler inlines), and seeking goes through the runtime's
 * `__player.renderSeek`, the same entry point the CLI's capture path uses.
 */

import { createServer, type Server } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { readFile } from "node:fs/promises";
import { getHyperframeRuntimeScript } from "@hyperframes/core";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface MeasuredElement {
  /**
   * Position in document order. Paint order matters: `#stage` carries the black
   * background *behind* the footage, and treating it as an overlay would report
   * the speaker as hidden in every composition. Only elements after the video
   * are drawn over it.
   */
  readonly orderIndex: number;
  /** DOM id when the author gave one — the handle a finding can be acted on with. */
  readonly domId: string | null;
  /** SDK identity, when the composition has been through the SDK. */
  readonly hfId: string | null;
  readonly tag: string;
  readonly classNames: readonly string[];
  readonly rect: Rect;
  readonly fontSizePx: number;
  readonly fontWeight: string;
  readonly color: string;
  /** Computed background-color, so a scrim can be composited rather than guessed at. */
  readonly backgroundColor: string;
  /** Corner radius, the cheapest signal that a fill is a designed surface. */
  readonly borderRadiusPx: number;
  /** Opacity multiplied down the ancestor chain — 0 means invisible on screen. */
  readonly effectiveOpacity: number;
  /** Own text content, trimmed, when this element is a text leaf. */
  readonly text: string | null;
  readonly isTextLeaf: boolean;
}

export interface FrameGeometry {
  readonly at: number;
  readonly stage: Rect;
  readonly elements: readonly MeasuredElement[];
  /** On-screen box of the composition's source video, when it has one. */
  readonly video: {
    readonly rect: Rect;
    readonly objectFit: string;
    readonly opacity: number;
    readonly orderIndex: number;
  } | null;
}

export interface MeasureOptions {
  /** Composition file inside the project dir. Default "index.html". */
  readonly compositionPath?: string;
  readonly browserPath?: string;
  readonly settleMs?: number;
  readonly navigationTimeoutMs?: number;
  /**
   * Serve a browser-decodable stand-in for a media file the browser cannot play.
   * Maps a project-relative path to the file to serve instead.
   *
   * Chromium builds without proprietary codecs — Playwright's among them —
   * cannot decode H.264, so a `<video src="clip.mp4">` paints black and any
   * comparison against a render measures the wrong thing. HyperFrames' own CLI
   * solves this with `snapshot --proxy`; this is the same idea for the
   * measurement path. Rendering is unaffected: the producer decodes with ffmpeg.
   */
  readonly mediaProxies?: Readonly<Record<string, string>>;
}

const MIME: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

/**
 * Serve a project directory, injecting the HyperFrames runtime into the
 * composition document so clip visibility and timeline seeking behave exactly
 * as they do under preview and render.
 */
async function serveProject(
  dir: string,
  compositionPath: string,
  mediaProxies: Readonly<Record<string, string>> = {},
): Promise<{ server: Server; url: string }> {
  const root = resolve(dir);
  const runtimeTag = `<script data-hyperframe-runtime="1">${getHyperframeRuntimeScript()}</script>`;

  // a small static file server: proxy lookup, path
  // guard, HTML injection, content type. Each branch is one server concern.
  // fallow-ignore-next-line complexity
  const server = createServer((req, res) => {
    // fallow-ignore-next-line complexity
    void (async () => {
      const urlPath = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
      const rel = urlPath === "/" ? compositionPath : urlPath.replace(/^\/+/, "");
      const proxied = mediaProxies[rel];
      const abs = proxied ? resolve(proxied) : resolve(root, normalize(rel));
      // Path-traversal guard applies to request-derived paths only; a proxy
      // path is supplied by the caller, not by the page.
      if (!proxied && !abs.startsWith(root + sep) && abs !== root) {
        res.writeHead(403).end("forbidden");
        return;
      }
      try {
        const info = await stat(abs);
        if (!info.isFile()) throw new Error("not a file");
        const ext = extname(abs).toLowerCase();
        if (ext === ".html") {
          const html = await readFile(abs, "utf8");
          const injected = html.includes("</head>")
            ? html.replace("</head>", () => `${runtimeTag}\n</head>`)
            : `${runtimeTag}${html}`;
          res.writeHead(200, { "content-type": MIME[".html"]! }).end(injected);
          return;
        }
        res.writeHead(200, {
          // A proxy is served under the original URL, so the content type must
          // describe the bytes, not the path the composition asked for.
          "content-type":
            MIME[extname(proxied ?? abs).toLowerCase()] ?? MIME[ext] ?? "application/octet-stream",
          "content-length": String(info.size),
          "accept-ranges": "bytes",
        });
        createReadStream(abs).pipe(res);
      } catch {
        res.writeHead(404).end("not found");
      }
    })();
  });

  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { server, url: `http://127.0.0.1:${port}/` };
}

function readStageSize(html: string): { width: number; height: number } {
  const width = Number(/data-width="(\d+)"/.exec(html)?.[1] ?? 1080);
  const height = Number(/data-height="(\d+)"/.exec(html)?.[1] ?? 1920);
  return { width, height };
}

/**
 * Open the composition in a browser, settled and seekable, and hand the page to
 * `fn`. This is the preview surface: the same document, runtime and seek path a
 * person looks at, which is what makes preview-versus-export a fair comparison.
 */
async function withCompositionPage<T>(
  projectDir: string,
  opts: MeasureOptions,
  fn: (page: PageLike, seek: (t: number) => Promise<void>) => Promise<T>,
): Promise<T> {
  const compositionPath = opts.compositionPath ?? "index.html";
  const html = await readFile(join(projectDir, compositionPath), "utf8");
  const viewport = readStageSize(html);

  const puppeteer = await import("puppeteer-core");
  const executablePath =
    opts.browserPath ?? process.env["HYPERFRAMES_BROWSER_PATH"] ?? process.env["CHROME_PATH"];
  if (!executablePath) {
    throw new Error("no Chrome executable: set HYPERFRAMES_BROWSER_PATH or pass browserPath");
  }

  const { server, url } = await serveProject(projectDir, compositionPath, opts.mediaProxies);
  const browser = await puppeteer.default.launch({
    headless: true,
    executablePath,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--autoplay-policy=no-user-gesture-required",
      "--force-device-scale-factor=1",
      "--hide-scrollbars",
    ],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
    await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: opts.navigationTimeoutMs ?? 30_000,
    });
    await page
      .waitForFunction(
        () =>
          Boolean((window as unknown as { __player?: unknown }).__player) ||
          Boolean((window as unknown as { __timelines?: unknown }).__timelines),
        { timeout: 15_000 },
      )
      .catch(() => undefined);
    await page.evaluate(() => document.fonts?.ready).catch(() => undefined);

    const seek = async (t: number): Promise<void> => {
      await page.evaluate(seekPage, t);
      // Seeking a <video> is asynchronous: the runtime sets currentTime and the
      // decoder presents the frame some milliseconds later. Screenshotting
      // before that lands compares the right graphics against the wrong footage
      // frame, which is a measurement artefact, not a parity failure.
      await (
        page as unknown as {
          evaluate(fn: (t: number) => Promise<void>, t: number): Promise<void>;
        }
      )
        .evaluate(waitForVideoFrame, t)
        .catch(() => undefined);
      await new Promise((ok) => setTimeout(ok, opts.settleMs ?? 60));
    };
    return await fn(page as PageLike, seek);
  } finally {
    await browser.close().catch(() => {});
    await new Promise<void>((ok) => server.close(() => ok()));
  }
}

/** The slice of puppeteer's Page this module uses. */
interface PageLike {
  evaluate(fn: () => unknown): Promise<unknown>;
  screenshot(opts: { path: string; type: "png" }): Promise<unknown>;
}

/**
 * Resolve once the composition's video has actually presented a frame at `t`.
 * Prefers requestVideoFrameCallback, which fires on presentation; falls back to
 * polling currentTime, then gives up rather than hanging.
 */
function waitForVideoFrame(t: number): Promise<void> {
  const video = document.querySelector("video");
  if (!video) return Promise.resolve();

  return new Promise<void>((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      clearInterval(poll);
      resolve();
    };
    const timer = setTimeout(done, 2000);
    const poll = setInterval(() => {
      if (Math.abs(video.currentTime - t) < 0.05 && video.readyState >= 2) done();
    }, 16);

    const rvfc = (
      video as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => number;
      }
    ).requestVideoFrameCallback;
    if (typeof rvfc === "function") rvfc.call(video, () => done());
    else video.addEventListener("seeked", () => done(), { once: true });
  });
}

/**
 * Measure laid-out geometry at each timestamp. One browser, one page, seeked
 * repeatedly — the composition is loaded once.
 */
export async function measureGeometry(
  projectDir: string,
  timestamps: readonly number[],
  opts: MeasureOptions = {},
): Promise<FrameGeometry[]> {
  return withCompositionPage(projectDir, opts, async (page, seek) => {
    const frames: FrameGeometry[] = [];
    for (const at of timestamps) {
      await seek(at);
      frames.push({ at, ...((await page.evaluate(measurePage)) as Omit<FrameGeometry, "at">) });
    }
    return frames;
  });
}

/**
 * Screenshot the preview at each timestamp. These are the frames the export is
 * compared against — captured from the live composition, not from a render.
 */
export async function capturePreviewFrames(
  projectDir: string,
  timestamps: readonly number[],
  outDir: string,
  opts: MeasureOptions = {},
): Promise<Array<{ at: number; path: string }>> {
  const { mkdir } = await import("node:fs/promises");
  await mkdir(outDir, { recursive: true });

  return withCompositionPage(projectDir, opts, async (page, seek) => {
    const shots: Array<{ at: number; path: string }> = [];
    for (const at of timestamps) {
      await seek(at);
      const path = join(outDir, `preview-${at.toFixed(2).replace(".", "_")}.png`);
      await page.screenshot({ path, type: "png" });
      shots.push({ at, path });
    }
    return shots;
  });
}

/** Seek through the runtime's own transport, falling back to raw timelines. */
function seekPage(t: number): void {
  const w = window as unknown as {
    __player?: { renderSeek?: (t: number) => void; seek?: (t: number) => void };
    __timelines?: Record<string, { time?: (t: number) => void }>;
  };
  if (typeof w.__player?.renderSeek === "function") {
    w.__player.renderSeek(t);
    return;
  }
  if (typeof w.__player?.seek === "function") {
    w.__player.seek(t);
    return;
  }
  for (const tl of Object.values(w.__timelines ?? {})) tl.time?.(t);
}

/** Collect the laid-out facts the validators reason about. */
function measurePage(): unknown {
  const stageEl = document.querySelector("[data-composition-id]") ?? document.body;
  const stageRect = stageEl.getBoundingClientRect();
  const toRect = (r: DOMRect) => ({ x: r.x, y: r.y, width: r.width, height: r.height });

  const effectiveOpacity = (el: Element): number => {
    let value = 1;
    let node: Element | null = el;
    while (node && node !== document.documentElement) {
      const cs = getComputedStyle(node);
      if (cs.display === "none" || cs.visibility === "hidden") return 0;
      value *= Number(cs.opacity || "1");
      node = node.parentElement;
    }
    return value;
  };

  const ownText = (el: Element): string | null => {
    let text = "";
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? "";
    }
    const trimmed = text.replace(/\s+/g, " ").trim();
    return trimmed.length > 0 ? trimmed : null;
  };

  const elements = Array.from(document.querySelectorAll("body *"))
    .filter((el) => !["SCRIPT", "STYLE", "AUDIO"].includes(el.tagName))
    .map((el, orderIndex) => {
      const cs = getComputedStyle(el);
      const text = ownText(el);
      return {
        orderIndex,
        domId: el.id || null,
        hfId: el.getAttribute("data-hf-id"),
        tag: el.tagName.toLowerCase(),
        classNames: Array.from(el.classList),
        rect: toRect(el.getBoundingClientRect()),
        fontSizePx: parseFloat(cs.fontSize) || 0,
        fontWeight: cs.fontWeight,
        color: cs.color,
        backgroundColor: cs.backgroundColor,
        borderRadiusPx: parseFloat(cs.borderRadius) || 0,
        effectiveOpacity: effectiveOpacity(el),
        text,
        isTextLeaf: text !== null,
      };
    });

  const videoEl = document.querySelector("video");
  const video = videoEl
    ? {
        rect: toRect(videoEl.getBoundingClientRect()),
        objectFit: getComputedStyle(videoEl).objectFit,
        opacity: effectiveOpacity(videoEl),
        orderIndex: elements.findIndex((e) => e.tag === "video"),
      }
    : null;

  return { stage: toRect(stageRect), elements, video };
}
