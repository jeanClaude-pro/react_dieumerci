import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src", import.meta.url));
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
});
const sources = files(src).map((path) => ({ path: path.slice(src.length + 1).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));
const using = (pattern: RegExp) => sources.filter(({ text }) => pattern.test(text)).map(({ path }) => path);

test("only the printing service opens a print dialog, and never through a popup", () => {
  assert.deepEqual(using(/\.print\(\)/), ["printing/printService.ts"]);
  assert.deepEqual(using(/window\.open\(/), []);
});

test("no code asks the server, a USB device or a local agent to print", () => {
  assert.deepEqual(using(/\/print\/(receipt|stub)/), []);
  assert.deepEqual(using(/navigator\.(usb|serial|bluetooth)|qz-tray|escpos/i), []);
});
