import type { Worker } from "tesseract.js";
import { extractExciterMac, isVendorMac } from "./mac";

// Reads a MAC off a label photo entirely on the device. The OCR engine
// is served from /public/ocr (copied there by tools/copy-ocr-assets.mjs)
// and the photo never leaves the phone.

export type MacReading = { mac: string; confident: boolean };

// Labels get photographed sideways, so try upright, then the quarter
// turns, then upside down.
const TURNS = [0, 90, 270, 180];
// Tesseract loses lines tilted more than a couple of degrees, which is
// most handheld shots, so the best turn is retried straightened.
const TILTS = [-4, 4, -2, 2];
// The MAC line is a small part of the frame; below this it's too few
// pixels per character, and above it each pass gets slow on a phone.
const PAGE_DIM = 2000;
const LINE_HEIGHT = 72;

const HEX_ONLY = "0123456789ABCDEF";
// tesseract.js PSM values: sparse text, and a single line.
const SPARSE_TEXT = "11";
const SINGLE_LINE = "7";

let workerPromise: Promise<Worker> | null = null;

function getWorker(): Promise<Worker> {
  workerPromise ??= (async () => {
    const { createWorker, OEM } = await import("tesseract.js");
    return createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: "/ocr/worker.min.js",
      corePath: "/ocr",
      langPath: "/ocr",
      workerBlobURL: false,
    });
  })().catch(() => {
    // Don't cache a failed download; the next tap should retry.
    workerPromise = null;
    throw new Error(
      "Couldn't load the label reader. It needs a connection the first time.",
    );
  });
  return workerPromise;
}

function turned(bitmap: ImageBitmap, degrees: number): HTMLCanvasElement {
  const scale = Math.min(2, PAGE_DIM / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const sideways = Math.round(degrees / 90) % 2 !== 0;
  const canvas = document.createElement("canvas");
  canvas.width = sideways ? h : w;
  canvas.height = sideways ? w : h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
  return canvas;
}

type Box = { x0: number; y0: number; x1: number; y1: number };

function enlarged(page: HTMLCanvasElement, box: Box): HTMLCanvasElement {
  const pad = Math.round((box.y1 - box.y0) * 0.4);
  const x = Math.max(0, box.x0 - pad);
  const y = Math.max(0, box.y0 - pad);
  const w = Math.min(page.width, box.x1 + pad) - x;
  const h = Math.min(page.height, box.y1 + pad) - y;
  const scale = LINE_HEIGHT / h;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = LINE_HEIGHT;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(page, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function macIn(text: string): string | null {
  const mac = extractExciterMac(text)?.mac;
  return mac && isVendorMac(mac) ? mac : null;
}

// Returns every MAC reading from one view of the photo, plus how much
// legible text there was, which tells the right way up from the wrong.
async function readPage(
  worker: Worker,
  page: HTMLCanvasElement,
): Promise<{ macs: string[]; legibility: number }> {
  await worker.setParameters({
    tessedit_pageseg_mode: SPARSE_TEXT as never,
    tessedit_char_whitelist: "",
    user_defined_dpi: "300",
  });
  const { data } = await worker.recognize(page, {}, { text: true, blocks: true });
  const lines = (data.blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) => p.lines),
  );
  const legibility = lines
    .flatMap((l) => l.words)
    .filter((w) => w.confidence > 70 && w.text.length > 2)
    .reduce((sum, w) => sum + w.text.length, 0);

  const line = lines.find((l) => macIn(l.text));
  if (!line) return { macs: [], legibility };

  // Second look at just the MAC, enlarged and limited to hex digits.
  const words = line.words.filter((w) => !/^\W*MAC\W*$/i.test(w.text));
  const box = words.length
    ? {
        x0: Math.min(...words.map((w) => w.bbox.x0)),
        x1: Math.max(...words.map((w) => w.bbox.x1)),
        y0: line.bbox.y0,
        y1: line.bbox.y1,
      }
    : line.bbox;
  await worker.setParameters({
    tessedit_pageseg_mode: SINGLE_LINE as never,
    tessedit_char_whitelist: HEX_ONLY,
  });
  const again = await worker.recognize(enlarged(page, box));
  const macs = [macIn(line.text), macIn(again.data.text)];
  return { macs: macs.filter((m) => m !== null), legibility };
}

// One engine is shared by every scan button, and a read is several
// steps with different settings, so scans take turns.
let queue: Promise<unknown> = Promise.resolve();

export function readMacFromImages(
  images: Blob[],
): Promise<MacReading | null> {
  const run = queue.then(() => readInTurn(images));
  queue = run.catch(() => undefined);
  return run;
}

async function readInTurn(images: Blob[]): Promise<MacReading | null> {
  const worker = await getWorker();
  const votes = new Map<string, number>();
  // Two reads agreeing is the only thing trusted without a warning.
  const tally = (macs: string[]): string | null => {
    for (const mac of macs) votes.set(mac, (votes.get(mac) ?? 0) + 1);
    return macs.find((mac) => votes.get(mac)! >= 2) ?? null;
  };

  for (const image of images) {
    const bitmap = await createImageBitmap(image, {
      imageOrientation: "from-image",
    });
    try {
      let best = { degrees: 0, legibility: -1 };
      for (const degrees of TURNS) {
        const { macs, legibility } = await readPage(
          worker,
          turned(bitmap, degrees),
        );
        const agreed = tally(macs);
        if (agreed) return { mac: agreed, confident: true };
        if (macs.length) {
          best = { degrees, legibility };
          break;
        }
        if (legibility > best.legibility) best = { degrees, legibility };
      }
      for (const tilt of TILTS) {
        const { macs } = await readPage(
          worker,
          turned(bitmap, best.degrees + tilt),
        );
        const agreed = tally(macs);
        if (agreed) return { mac: agreed, confident: true };
      }
    } finally {
      bitmap.close();
    }
  }
  const [unsure] = votes.keys();
  return unsure ? { mac: unsure, confident: false } : null;
}
