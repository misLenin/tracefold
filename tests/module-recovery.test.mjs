import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
const scriptMatch = layout.match(/const MODULE_RECOVERY_SCRIPT = `([\s\S]*?)`;/u);
assert.ok(scriptMatch, "MODULE_RECOVERY_SCRIPT should remain inline in the root layout");
const recoveryScript = scriptMatch[1];

function createRuntime({ stored = null, failStorageRead = false, failStorageWrite = false } = {}) {
  const windowHandlers = new Map();
  const documentHandlers = new Map();
  const mounted = new Map();
  const timers = [];
  let storedValue = stored;
  let reloads = 0;

  function createElement(tagName) {
    return {
      tagName,
      id: "",
      style: { cssText: "" },
      children: [],
      setAttribute() {},
      addEventListener(name, listener) {
        this.listeners ??= new Map();
        this.listeners.set(name, listener);
      },
      append(...children) {
        this.children.push(...children);
      },
    };
  }

  const appendMounted = (element) => {
    if (element.id) mounted.set(element.id, element);
  };
  const document = {
    body: { append: appendMounted },
    documentElement: { append: appendMounted },
    createElement,
    getElementById(id) {
      return mounted.get(id) ?? null;
    },
    addEventListener(name, listener) {
      documentHandlers.set(name, listener);
    },
  };
  const window = {
    location: {
      pathname: "/projects/import-test/export",
      search: "?format=agent",
      reload() {
        reloads += 1;
      },
    },
    sessionStorage: {
      getItem() {
        if (failStorageRead) throw new Error("storage blocked");
        return storedValue;
      },
      setItem(_key, value) {
        if (failStorageWrite) throw new Error("storage blocked");
        storedValue = value;
      },
      removeItem() {
        storedValue = null;
      },
    },
    addEventListener(name, listener) {
      windowHandlers.set(name, listener);
    },
    setTimeout(listener, delay) {
      timers.push({ listener, delay });
      return timers.length;
    },
  };

  vm.runInNewContext(recoveryScript, {
    window,
    document,
    Date,
    JSON,
  });

  return {
    documentHandlers,
    get reloads() {
      return reloads;
    },
    get storedValue() {
      return storedValue;
    },
    mounted,
    timers,
    windowHandlers,
  };
}

function dispatchPreloadError(runtime, message = "Failed to fetch dynamically imported module") {
  let prevented = false;
  runtime.windowHandlers.get("vite:preloadError")({
    payload: { message },
    preventDefault() {
      prevented = true;
    },
  });
  return prevented;
}

test("reloads once after the first stale-module failure", () => {
  const runtime = createRuntime();
  assert.equal(dispatchPreloadError(runtime), true);
  assert.match(runtime.storedValue, /projects\/import-test\/export/u);
  const reloadTimer = runtime.timers.find((timer) => timer.delay === 1800);
  assert.ok(reloadTimer);
  reloadTimer.listener();
  assert.equal(runtime.reloads, 1);
  assert.equal(runtime.mounted.size, 0);
});

test("shows a standalone recovery panel after a repeated failure", () => {
  const stored = JSON.stringify({
    url: "/projects/import-test/export?format=agent",
    at: Date.now(),
  });
  const runtime = createRuntime({ stored });
  assert.equal(dispatchPreloadError(runtime), true);
  assert.ok(runtime.mounted.has("tracepilot-module-recovery"));
  assert.equal(runtime.timers.some((timer) => timer.delay === 1800), false);
});

test("shows the standalone panel when session storage is unavailable", () => {
  const runtime = createRuntime({ failStorageRead: true });
  assert.equal(dispatchPreloadError(runtime), true);
  assert.ok(runtime.mounted.has("tracepilot-module-recovery"));
  assert.equal(runtime.reloads, 0);
});

test("shows the standalone panel when the retry marker cannot be written", () => {
  const runtime = createRuntime({ failStorageWrite: true });
  assert.equal(dispatchPreloadError(runtime), true);
  assert.ok(runtime.mounted.has("tracepilot-module-recovery"));
  assert.equal(runtime.timers.some((timer) => timer.delay === 1800), false);
});
