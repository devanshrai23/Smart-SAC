import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup, configure } from "@testing-library/react";

// The first screen of a test file can take over a second (the default) on a busy computer
configure({ asyncUtilTimeout: 5000 });

afterEach(() => cleanup());

// Browser APIs jsdom doesn't have, used by pages (scrolling a chat) and Radix components
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
// Tests run at desktop width unless they say otherwise
if (!window.matchMedia) window.matchMedia = (media) => Object.assign(new EventTarget(), { media, matches: true, onchange: null, addListener() {}, removeListener() {} });
if (!("ResizeObserver" in globalThis)) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
