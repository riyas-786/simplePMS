// Runs every *.spec.ts file under src/app with Node's built-in test runner.
// The specs use describe / it / expect (the same words Angular's Vitest runner uses); this file supplies them.
// Needs Node 22.18 or newer (it runs TypeScript directly).
import { register } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

register('./spec-hooks.mjs', import.meta.url);

const make = (actual, negate) => {
  const check = (condition, message) => (negate ? assert.ok(!condition, `NOT: ${message}`) : assert.ok(condition, message));
  const show = (v) => JSON.stringify(v);
  return {
    get not() {
      return make(actual, !negate);
    },
    toBe: (e) => check(Object.is(actual, e), `${show(actual)} should be ${show(e)}`),
    toEqual: (e) => {
      let same = true;
      try {
        assert.deepStrictEqual(actual, e);
      } catch {
        same = false;
      }
      check(same, `${show(actual)} should equal ${show(e)}`);
    },
    toContain: (e) => check(actual.includes(e), `${show(actual)} should contain ${show(e)}`),
    toBeNull: () => check(actual === null, `${show(actual)} should be null`),
    toBeTruthy: () => check(Boolean(actual), `${show(actual)} should be truthy`),
  };
};

globalThis.describe = describe;
globalThis.it = it;
globalThis.expect = (actual) => make(actual, false);

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app');
for (const file of readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.spec.ts'))) {
  await import(pathToFileURL(path.join(dir, file)).href);
}
