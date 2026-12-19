import { vi } from "vitest";

interface FakeImages {
  decode?: (() => Promise<void>) | undefined;
  size?: number;
  /** Images whose address contains this text have no dimensions. */
  failing?: string;
}

let images: FakeImages = {};

/** jsdom does not load images: describes how they behave in print frames. */
export function allowImages(options: FakeImages = {}) {
  images = { size: 328, decode: () => Promise.resolve(), ...options };
}

/**
 * jsdom has neither iframe srcdoc nor print(): writes the document into the
 * frame and records the sections of every print dialog.
 */
export function controlPrintFrames() {
  const control = {
    printed: [] as string[][],
    onPrint: (win: Window) => { win.dispatchEvent(new Event("afterprint")); },
  };
  vi.spyOn(HTMLIFrameElement.prototype, "srcdoc", "set").mockImplementation(function (this: HTMLIFrameElement, html: string) {
    // Parsed once the frame is attached; stands in for the browser's own load.
    const native = new MutationObserver(() => {
      if (!this.isConnected) return;
      native.disconnect();
      const win = this.contentWindow!;
      const parsed = new DOMParser().parseFromString(html, "text/html");
      win.document.replaceChild(win.document.importNode(parsed.documentElement, true), win.document.documentElement);
      for (const image of win.document.images) {
        const size = images.failing && image.src.includes(images.failing) ? 0 : images.size;
        Object.defineProperties(image, {
          complete: { value: true },
          naturalWidth: { value: size },
          naturalHeight: { value: size },
          decode: { value: images.decode },
        });
      }
      win.requestAnimationFrame = (callback) => window.setTimeout(() => callback(0), 0);
      win.focus = () => undefined;
      win.print = () => {
        control.printed.push([...win.document.querySelectorAll<HTMLElement>("[data-print-section]")].map((node) => node.dataset.printSection!));
        control.onPrint(win);
      };
      this.dispatchEvent(new Event("load"));
    });
    native.observe(document.body, { childList: true });
  });
  return control;
}
