// jsdom gaps the WorkSuite UI shell relies on.
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
if (!('ResizeObserver' in window)) {
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
// Node 25 defines a global localStorage without --localstorage-file that shadows jsdom's: use an in-memory one
// that, like Storage, keeps items as its own keys (Object.keys(localStorage) lists them).
if (typeof globalThis.localStorage?.setItem !== 'function') {
  class MemoryStorage {
    [k: string]: unknown;
    get length() { return Object.keys(this).length; }
    key(i: number) { return Object.keys(this)[i] ?? null; }
    getItem(k: string) { return Object.prototype.hasOwnProperty.call(this, k) ? String(this[k]) : null; }
    setItem(k: string, v: string) { this[k] = String(v); }
    removeItem(k: string) { delete this[k]; }
    clear() { for (const k of Object.keys(this)) delete this[k]; }
  }
  Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true });
}
