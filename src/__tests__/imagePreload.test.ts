import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initImagePreload, warmImage, type LazyImage } from '../utils/imagePreload';

class FakeImage implements LazyImage {
  loading: HTMLImageElement['loading'] = 'lazy';
  fetchPriority?: string;
  decoded = 0;
  rejectDecode = false;

  constructor(private readonly shutter: FakeElement | null = null) {}

  decode() {
    this.decoded += 1;
    return this.rejectDecode ? Promise.reject(new Error('decode failed')) : Promise.resolve();
  }

  closest(selector: string) {
    return selector === '[data-reveal="shutter"]' ? (this.shutter as unknown as Element | null) : null;
  }
}

class FakeElement {
  listeners = new Map<string, Set<() => void>>();

  constructor(
    public readonly images: FakeImage[] = [],
    private readonly href: string | null = null,
  ) {}

  getAttribute(name: string) {
    return name === 'href' ? this.href : null;
  }

  querySelectorAll(selector: string) {
    if (selector === 'img[loading="lazy"]') {
      return this.images.filter((image) => image.loading === 'lazy');
    }
    return [];
  }

  addEventListener(type: string, listener: () => void) {
    const group = this.listeners.get(type) ?? new Set();
    group.add(listener);
    this.listeners.set(type, group);
  }

  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string) {
    for (const listener of Array.from(this.listeners.get(type) ?? [])) listener();
  }
}

class FakeWindow {
  listeners = new Map<string, Set<() => void>>();

  addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    const fn = listener as () => void;
    const group = this.listeners.get(type) ?? new Set();
    group.add(fn);
    this.listeners.set(type, group);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    this.listeners.get(type)?.delete(listener as () => void);
  }

  emit(type: string) {
    for (const listener of Array.from(this.listeners.get(type) ?? [])) listener();
  }
}

class FakeObserver {
  static all: FakeObserver[] = [];
  observed: unknown[] = [];
  disconnected = false;

  constructor(
    public callback: (entries: unknown[]) => void,
    public options: IntersectionObserverInit,
  ) {
    FakeObserver.all.push(this);
  }

  observe(node: unknown) {
    this.observed.push(node);
  }

  unobserve(node: unknown) {
    this.observed = this.observed.filter((other) => other !== node);
  }

  disconnect() {
    this.disconnected = true;
    this.observed = [];
  }

  enter(...nodes: unknown[]) {
    this.callback(nodes.map((target) => ({ target, isIntersecting: true })));
  }
}

function buildScene(readyState: DocumentReadyState = 'complete') {
  const ospecShutter = new FakeElement();
  const ospecImg = new FakeImage(ospecShutter);
  const projectShutter = new FakeElement();
  const projectImg = new FakeImage(projectShutter);
  const ospecSection = new FakeElement([ospecImg]);
  const projectsSection = new FakeElement([projectImg]);
  const ospecAnchor = new FakeElement([], '#ospec');
  const projectsAnchor = new FakeElement([], '#projects');
  const emptyAnchor = new FakeElement([], '#');
  const win = new FakeWindow();

  const sections: Record<string, FakeElement> = {
    '#ospec': ospecSection,
    '#projects': projectsSection,
  };

  const root = {
    readyState,
    querySelector: (selector: string) => sections[selector] ?? null,
    querySelectorAll: (selector: string) => {
      if (selector === 'img[loading="lazy"]') return [ospecImg, projectImg].filter((img) => img.loading === 'lazy');
      if (selector === 'a[href^="#"]') return [ospecAnchor, projectsAnchor, emptyAnchor];
      return [];
    },
  };

  return {
    root: root as unknown as Document,
    win: win as unknown as Window & { emit: (type: string) => void; listeners: Map<string, Set<() => void>> },
    ospecShutter,
    ospecImg,
    projectShutter,
    projectImg,
    ospecSection,
    projectsSection,
    ospecAnchor,
    projectsAnchor,
  };
}

describe('imagePreload', () => {
  beforeEach(() => {
    FakeObserver.all = [];
    vi.stubGlobal('IntersectionObserver', FakeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('promotes a lazy image once with low priority and triggers decode without failing on errors', async () => {
    const lazy = new FakeImage();
    lazy.rejectDecode = true;
    warmImage(lazy);
    warmImage(lazy);

    expect(lazy.loading).toBe('eager');
    expect(lazy.fetchPriority).toBe('low');
    expect(lazy.decoded).toBe(1);

    const eager = new FakeImage();
    eager.loading = 'eager';
    eager.fetchPriority = 'high';
    warmImage(eager);

    expect(eager.fetchPriority).toBe('high');
    expect(eager.decoded).toBe(0);
  });

  it('waits for load before attaching the proximity observer, then observes shutter containers', () => {
    const { root, win, ospecShutter, ospecImg, projectShutter, projectImg } = buildScene('interactive');
    initImagePreload(root, { win, saveData: false });

    expect(FakeObserver.all).toHaveLength(0);
    expect(ospecImg.loading).toBe('lazy');

    win.emit('load');

    expect(FakeObserver.all).toHaveLength(1);
    const observer = FakeObserver.all[0];
    expect(observer.options.rootMargin).toBe('150% 0px 150% 0px');
    expect(observer.observed).toEqual([ospecShutter, projectShutter]);

    observer.enter(ospecShutter);
    expect(ospecImg.loading).toBe('eager');
    expect(ospecImg.fetchPriority).toBe('low');
    expect(ospecImg.decoded).toBe(1);
    expect(projectImg.loading).toBe('lazy');
    expect(observer.observed).toEqual([projectShutter]);
  });

  it('starts observing immediately if the user scrolls before load completes', () => {
    const { root, win, ospecShutter } = buildScene('interactive');
    initImagePreload(root, { win, saveData: false });

    win.emit('scroll');

    expect(FakeObserver.all).toHaveLength(1);
    expect(FakeObserver.all[0].observed).toContain(ospecShutter);
    // Un load posterior no crea un segundo observador.
    win.emit('load');
    expect(FakeObserver.all).toHaveLength(1);
  });

  it('warms a section when the user shows intent on its anchor link', () => {
    const { root, win, projectsAnchor, projectImg, ospecImg } = buildScene('complete');
    initImagePreload(root, { win, saveData: false });

    projectsAnchor.emit('mouseenter');

    expect(projectImg.loading).toBe('eager');
    expect(projectImg.decoded).toBe(1);
    expect(ospecImg.loading).toBe('lazy');
  });

  it('skips speculative proximity and hover preloading under saveData, while still warming on click', () => {
    const { root, win, projectsAnchor, projectImg } = buildScene('complete');
    initImagePreload(root, { win, saveData: true });

    expect(FakeObserver.all).toHaveLength(0);

    projectsAnchor.emit('mouseenter');
    projectsAnchor.emit('focus');
    projectsAnchor.emit('touchstart');
    expect(projectImg.loading).toBe('lazy');

    projectsAnchor.emit('click');
    expect(projectImg.loading).toBe('eager');
    expect(projectImg.decoded).toBe(1);
  });

  it('disconnects observer and listeners on destroy', () => {
    const { root, win, projectsAnchor, projectImg } = buildScene('interactive');
    const preload = initImagePreload(root, { win, saveData: false });

    preload.destroy();
    win.emit('load');
    projectsAnchor.emit('mouseenter');
    projectsAnchor.emit('click');

    expect(FakeObserver.all).toHaveLength(0);
    expect(projectImg.loading).toBe('lazy');
  });
});
