import { afterEach, describe, expect, it, vi } from "vitest";
import { installSystemTheme } from "../src/lib/systemTheme";

function mockSystemTheme(initiallyDark: boolean) {
  let listener: ((event: MediaQueryListEvent) => void) | undefined;
  const media = {
    matches: initiallyDark,
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addEventListener: vi.fn((_name: string, callback: (event: MediaQueryListEvent) => void) => { listener = callback; }),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  } as unknown as MediaQueryList;
  vi.stubGlobal("matchMedia", vi.fn(() => media));
  return { media, change: (matches: boolean) => listener?.({ matches } as MediaQueryListEvent) };
}

describe("system PWA theme", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute("data-color-scheme");
    document.documentElement.style.removeProperty("color-scheme");
    document.head.innerHTML = "";
  });

  it("starts in the phone's light appearance and updates browser chrome", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#000000">';
    mockSystemTheme(false);
    installSystemTheme();

    expect(document.documentElement.dataset.colorScheme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#f5f7f4");
  });

  it("follows a live phone appearance change without a reload", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#000000">';
    const system = mockSystemTheme(false);
    const cleanup = installSystemTheme();

    system.change(true);
    expect(document.documentElement.dataset.colorScheme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#0d1511");

    cleanup();
    expect(system.media.removeEventListener).toHaveBeenCalledOnce();
  });
});


