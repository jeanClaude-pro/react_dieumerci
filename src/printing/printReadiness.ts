import { PrintError } from "./printErrors";
import { QR_IMAGE_SELECTOR } from "./printDocument";

/** Upper bounds that detect a failure; readiness itself is event-driven. */
export const READINESS_TIMEOUT_MS = 15_000;
const OPTIONAL_IMAGE_TIMEOUT_MS = 3_000;

export function withTimeout<T>(promise: Promise<T>, milliseconds: number, onTimeout: () => Error): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(onTimeout()), milliseconds);
    promise.then(
      (value) => { window.clearTimeout(timer); resolve(value); },
      (error) => { window.clearTimeout(timer); reject(error); },
    );
  });
}

/** Loaded, decoded and with real dimensions: cached, uncached and data URL images alike. */
async function imageReady(image: HTMLImageElement): Promise<void> {
  if (!image.complete) {
    await new Promise<void>((resolve, reject) => {
      image.addEventListener("load", () => resolve(), { once: true });
      image.addEventListener("error", () => reject(new PrintError("image-failed", "A print image failed to load.")), { once: true });
    });
  }
  if (image.naturalWidth <= 0 || image.naturalHeight <= 0) {
    throw new PrintError("image-failed", "A print image has invalid dimensions.");
  }
  if (typeof image.decode === "function") {
    try { await image.decode(); }
    catch (error) { throw new PrintError("image-failed", "A print image could not be decoded.", error); }
  }
}

async function qrReady(image: HTMLImageElement): Promise<void> {
  try { await imageReady(image); }
  catch (error) { throw new PrintError("qr-invalid", error instanceof Error ? error.message : "Invalid QR image.", error); }
  if (image.naturalWidth !== image.naturalHeight) {
    throw new PrintError("qr-invalid", "The QR image is not square.");
  }
}

/** Decorative images (logo watermark) never block a receipt: dropped if unavailable. */
async function optionalImageReady(image: HTMLImageElement): Promise<void> {
  try {
    await withTimeout(imageReady(image), OPTIONAL_IMAGE_TIMEOUT_MS, () => new PrintError("image-failed", "Optional image timed out."));
  } catch {
    image.remove();
  }
}

function renderedFrames(win: Window): Promise<void> {
  // A hidden tab gets no animation frames; the forced layout below is enough.
  if (document.visibilityState === "hidden") return Promise.resolve();
  return new Promise((resolve) => win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve())));
}

function checkQrCodes(target: Document): HTMLImageElement[] {
  const codes: HTMLImageElement[] = [];
  for (const section of target.querySelectorAll("[data-requires-qr]")) {
    const found = section.querySelectorAll<HTMLImageElement>(QR_IMAGE_SELECTOR);
    if (found.length !== 1 || !found[0].getAttribute("src")) {
      throw new PrintError("qr-missing", "A required QR code is missing from the print document.");
    }
    codes.push(found[0]);
  }
  return codes;
}

/** Receipt and stub of one sale carry the same token, hence the same QR image. */
export function checkSameQr(targets: Document[]): void {
  const images = new Set(targets.flatMap((target) => checkQrCodes(target).map((code) => code.getAttribute("src"))));
  if (images.size > 1) throw new PrintError("qr-invalid", "The documents of one print job carry different QR codes.");
}

/** Resolves once the loaded document can be printed exactly as designed; rejects otherwise. */
export function waitUntilPrintable(win: Window, timeoutMs = READINESS_TIMEOUT_MS): Promise<void> {
  return withTimeout(
    (async () => {
      const target = win.document;
      const codes = checkQrCodes(target);
      await Promise.all(
        Array.from(target.images).map((image) => {
          if (codes.includes(image)) return qrReady(image);
          return "printOptional" in image.dataset ? optionalImageReady(image) : imageReady(image);
        }),
      );
      if (target.fonts?.ready) await target.fonts.ready;
      await renderedFrames(win);
      void target.body.getBoundingClientRect().height;
    })(),
    timeoutMs,
    () => new PrintError("not-ready", "The print document did not become ready in time."),
  );
}
