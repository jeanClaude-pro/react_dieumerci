import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { clearAuthStorage, safeReturnPath } from "../src/lib/sessionManager";

const SRC = join(process.cwd(), "src");
const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.(ts|tsx|js)$/.test(file))
  .map((file) => ({ file, code: readFileSync(join(SRC, file), "utf8") }));
const filesWith = (pattern: RegExp) => sources.filter(({ code }) => pattern.test(code)).map(({ file }) => file);

describe("page opened after signing in", () => {
  it.each(["/", "/sales?x=1", "/reports/cash-closing"])("accepts %s", (path) => {
    expect(safeReturnPath(path)).toBe(path);
  });

  it.each(["//evil.test", "/\\evil.test", "/\t/evil.test", "/\n/evil.test", "/.//evil.test", "https://evil.test", "javascript:alert(1)", "sales", "", null, undefined])(
    "refuses %j", (path) => { expect(safeReturnPath(path)).toBeNull(); },
  );
});

describe("old session token", () => {
  beforeEach(() => localStorage.clear());

  it("is removed when the session ends", () => {
    localStorage.setItem("token", "current");
    localStorage.setItem("authToken", "old");
    clearAuthStorage();
    expect(localStorage.getItem("token")).toBeNull();
    expect(localStorage.getItem("authToken")).toBeNull();
  });

  it("is never read", () => {
    expect(filesWith(/getItem\(\s*["'`]authToken["'`]/)).toEqual([]);
  });
});

// Everything under src/ is sent to every visitor, signed in or not.
describe("what the browser receives", () => {
  it("reads the source files", () => expect(sources.length).toBeGreaterThan(100));

  it("holds no secret", () => {
    expect(filesWith(/mongodb(\+srv)?:\/\/|JWT_SECRET|ENCRYPTION_KEY|VAPID_PRIVATE|-----BEGIN|\bsk_(live|test)_|\bAKIA[0-9A-Z]{16}|\bAIza[\w-]{30}|\beyJ[\w-]{10,}\.eyJ/)).toEqual([]);
  });

  it("uses no build variable but the address of the server", () => {
    const names = sources.flatMap(({ code }) => [...code.matchAll(/import\.meta\.env\.(VITE_\w+)/g)].map((match) => match[1]));
    expect([...new Set(names)]).toEqual(["VITE_API_URL"]);
    expect(filesWith(/import\.meta\.env(?!\.\w)/)).toEqual([]);
  });

  it("never turns text into code or raw HTML", () => {
    expect(filesWith(/dangerouslySetInnerHTML|\.(inner|outer)HTML\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(/)).toEqual([]);
    // The print frame: its values go through escapeHtml.
    expect(filesWith(/\.srcdoc\s*=/).map((file) => file.replace(/\\/g, "/"))).toEqual(["printing/printService.ts"]);
  });
});
