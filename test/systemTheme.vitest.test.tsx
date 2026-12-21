import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup as cleanupDom, fireEvent, render, screen } from "@testing-library/react";
import "../src/i18n";
import ThemeToggle from "../src/components/ui/ThemeToggle";
import { getThemePreference, installSystemTheme, setThemePreference, THEME_STORAGE_KEY } from "../src/lib/systemTheme";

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
    cleanupDom();
    localStorage.clear();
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

  it("a pinned dark or light choice wins over the device and survives a restart", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#000000">';
    const system = mockSystemTheme(false);
    const cleanup = installSystemTheme();

    setThemePreference("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement.dataset.colorScheme).toBe("dark");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#0d1511");

    // The device switching appearance does not override the pinned choice.
    system.change(false);
    expect(document.documentElement.dataset.colorScheme).toBe("dark");
    cleanup();

    // Next launch: the stored choice is applied even though the device is dark.
    mockSystemTheme(true);
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    const cleanupAgain = installSystemTheme();
    expect(getThemePreference()).toBe("light");
    expect(document.documentElement.dataset.colorScheme).toBe("light");
    cleanupAgain();
  });

  it("going back to Système forgets the pin and follows the device again", () => {
    const system = mockSystemTheme(true);
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    const cleanup = installSystemTheme();
    expect(document.documentElement.dataset.colorScheme).toBe("light");

    setThemePreference("system");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.colorScheme).toBe("dark");
    system.change(false);
    expect(document.documentElement.dataset.colorScheme).toBe("light");
    cleanup();
  });

  it("ignores an unknown stored value", () => {
    mockSystemTheme(true);
    localStorage.setItem(THEME_STORAGE_KEY, "purple");
    const cleanup = installSystemTheme();
    expect(getThemePreference()).toBe("system");
    expect(document.documentElement.dataset.colorScheme).toBe("dark");
    cleanup();
  });

  it("the appearance switch marks the active choice and applies a new one at once", () => {
    mockSystemTheme(false);
    const cleanup = installSystemTheme();
    render(<ThemeToggle />);

    expect(screen.getByRole("button", { name: "Système" })).toHaveAttribute("aria-pressed", "true");
    act(() => { fireEvent.click(screen.getByRole("button", { name: "Sombre" })); });
    expect(screen.getByRole("button", { name: "Sombre" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Système" })).toHaveAttribute("aria-pressed", "false");
    expect(document.documentElement.dataset.colorScheme).toBe("dark");
    cleanup();
  });

  it("the compact switch cycles Système → Clair → Sombre", () => {
    mockSystemTheme(false);
    const cleanup = installSystemTheme();
    render(<ThemeToggle compact />);

    const button = () => screen.getByRole("button");
    expect(button()).toHaveAccessibleName(/Apparence : Système\. Passer en mode Clair/);
    act(() => { fireEvent.click(button()); });
    expect(getThemePreference()).toBe("light");
    act(() => { fireEvent.click(button()); });
    expect(getThemePreference()).toBe("dark");
    expect(button()).toHaveAccessibleName(/Passer en mode Système/);
    act(() => { fireEvent.click(button()); });
    expect(getThemePreference()).toBe("system");
    cleanup();
  });
});
