/**
 * The only place in the application that opens a print dialog.
 *
 * Documents are rendered in a hidden same-origin frame: unlike a pop-up
 * window it needs no click, so a receipt can follow a sale that took several
 * seconds to save without being stopped by the pop-up blocker.
 *
 * A web page cannot know whether paper came out. The service reports that the
 * dialog was opened and closed, never that a document was printed.
 */
import { PrintError } from "./printErrors";
import { fitPagesToContent, renderPrintHtml, type PrintDocument } from "./printDocument";
import { loadPrintPreferences, type PrintPreferences } from "./printPreferences";
import { checkSameQr, READINESS_TIMEOUT_MS, waitUntilPrintable, withTimeout } from "./printReadiness";

/** closed: the dialog closed (printed or cancelled). unconfirmed: the browser never told us. */
export type PrintOutcome = "closed" | "unconfirmed";
export type PrintPhase = "preparing" | "dialog";

export interface PrintOptions {
  /** Identifies the document: a second request while the first is running joins it. */
  key: string;
  preferences?: PrintPreferences;
  readinessTimeoutMs?: number;
  /** "dialog" receives the ids of the sections in the dialog being opened. */
  onPhase?: (phase: PrintPhase, sectionIds: string[]) => void;
}

const DIALOG_CLOSE_TIMEOUT_MS = 30_000;
// Some browsers still read the frame after the dialog closes.
const FRAME_CLEANUP_DELAY_MS = 60_000;

const active = new Map<string, Promise<PrintOutcome>>();
let queue: Promise<unknown> = Promise.resolve();

async function createFrame(html: string, timeoutMs: number): Promise<HTMLIFrameElement> {
  const frame = document.createElement("iframe");
  frame.title = "print";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.dataset.printFrame = "";
  // Off screen but laid out: a display:none frame prints blank pages.
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;";
  frame.srcdoc = html;
  const loaded = new Promise<void>((resolve, reject) => {
    frame.addEventListener("load", () => resolve(), { once: true });
    frame.addEventListener("error", () => reject(new PrintError("frame-failed", "The print frame failed to load.")), { once: true });
  });
  document.body.append(frame);
  try {
    await withTimeout(loaded, timeoutMs, () => new PrintError("not-ready", "The print frame did not load in time."));
    if (!frame.contentWindow?.document.querySelector("[data-print-section]")) {
      throw new PrintError("frame-failed", "The print frame is empty.");
    }
    return frame;
  } catch (error) {
    frame.remove();
    throw error;
  }
}

/** Opens the dialog, then waits for the browser to report that it closed. */
function openDialog(win: Window): Promise<PrintOutcome> {
  return new Promise((resolve, reject) => {
    let timer = 0;
    let settled = false;
    const finish = (outcome: PrintOutcome) => {
      settled = true;
      window.clearTimeout(timer);
      win.removeEventListener("afterprint", closed);
      resolve(outcome);
    };
    const closed = () => finish("closed");
    win.addEventListener("afterprint", closed);
    try {
      win.focus();
      win.print(); // Blocks until the dialog closes in most desktop browsers.
    } catch (error) {
      win.removeEventListener("afterprint", closed);
      reject(new PrintError("dialog-failed", "The browser refused to open the print dialog.", error));
      return;
    }
    if (!settled) timer = window.setTimeout(() => finish("unconfirmed"), DIALOG_CLOSE_TIMEOUT_MS);
  });
}

async function runJob(source: PrintDocument, options: PrintOptions): Promise<PrintOutcome> {
  const preferences = options.preferences ?? loadPrintPreferences();
  const timeoutMs = options.readinessTimeoutMs ?? READINESS_TIMEOUT_MS;
  if (source.sections.length === 0) throw new PrintError("empty", "Nothing to print.");

  // Shop rule: receipt and stub are never in the same print. Each thermal
  // document gets its own dialog, the next one opening when the last closes.
  const parts = source.format === "thermal" ? source.sections.map((section) => ({ ...source, sections: [section] })) : [source];
  const frames: HTMLIFrameElement[] = [];
  const focused = document.activeElement;
  let dialogOpened = false;
  options.onPhase?.("preparing", source.sections.map((section) => section.id));

  try {
    // Every document is checked before the first dialog opens.
    for (const part of parts) {
      const frame = await createFrame(renderPrintHtml(part, preferences), timeoutMs);
      frames.push(frame);
      const win = frame.contentWindow!;
      await waitUntilPrintable(win, timeoutMs);
      if (source.format === "thermal" && preferences.pageLength === "fit") fitPagesToContent(win.document, preferences);
    }
    checkSameQr(frames.map((frame) => frame.contentWindow!.document));
    let outcome: PrintOutcome = "closed";
    for (const [index, frame] of frames.entries()) {
      options.onPhase?.("dialog", parts[index].sections.map((section) => section.id));
      dialogOpened = true;
      if ((await openDialog(frame.contentWindow!)) === "unconfirmed") outcome = "unconfirmed";
    }
    return outcome;
  } finally {
    const removeFrames = () => frames.forEach((frame) => frame.remove());
    if (dialogOpened) window.setTimeout(removeFrames, FRAME_CLEANUP_DELAY_MS);
    else removeFrames();
    if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
  }
}

/**
 * Prepares a document, checks it, and opens its print dialogs: one per thermal
 * document (receipt, then stub), one for a whole A4 report. Jobs run one at a
 * time, in the order requested. Rejects with a PrintError, in which case
 * nothing was sent to the dialog for the failing document.
 */
export function printDocument(source: PrintDocument, options: PrintOptions): Promise<PrintOutcome> {
  const running = active.get(options.key);
  if (running) return running;
  const job = queue.then(() => runJob(source, options));
  queue = job.catch(() => undefined);
  active.set(options.key, job);
  const release = () => { active.delete(options.key); };
  job.then(release, release);
  return job;
}
