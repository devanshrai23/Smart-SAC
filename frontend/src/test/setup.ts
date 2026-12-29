import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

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
