/**
 * Precarga imágenes diferidas antes de que entren en pantalla sin competir con la carga inicial:
 * observa cada contenedor con un margen amplio tras el evento `load`, calienta las secciones
 * destino al pasar el cursor, enfocar o pulsar un ancla interna, y llama a `decode()` para que
 * lleguen listas al abrir el obturador. Respeta `navigator.connection.saveData`.
 */

export interface ImagePreloadOptions {
  /** Margen del observador para adelantarse al scroll. */
  margin?: string;
  /** Cuando el usuario pide ahorro de datos, se omite la precarga especulativa. */
  saveData?: boolean;
  /** Ventana inyectable para pruebas deterministas. */
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
}

export interface ImagePreload {
  /** Promueve ya las imágenes diferidas dentro de `container`. */
  warmWithin(container: ParentNode): void;
  /** Desconecta observadores y escuchas. */
  destroy(): void;
}

export type LazyImage = Pick<HTMLImageElement, 'loading'> & {
  fetchPriority?: string;
  decode?: () => Promise<void>;
  closest?: (selector: string) => Element | null;
};

type PreloadRoot = Pick<Document, 'querySelectorAll' | 'querySelector'> & {
  readyState?: DocumentReadyState;
};

const warmed = new WeakSet<object>();

function prefersReducedData(): boolean {
  if (typeof navigator === 'undefined') return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return Boolean(connection?.saveData);
}

/** Promueve una imagen diferida a `eager` con prioridad baja y dispara su decodificación. */
export function warmImage(img: LazyImage): void {
  if (warmed.has(img) || img.loading !== 'lazy') return;
  warmed.add(img);
  if (img.fetchPriority !== 'high') img.fetchPriority = 'low';
  img.loading = 'eager';
  if (typeof img.decode === 'function') {
    img.decode().catch(() => {});
  }
}

/** Promueve todas las imágenes diferidas dentro de `container`. */
export function warmImages(container: ParentNode): void {
  container.querySelectorAll<HTMLImageElement>('img[loading="lazy"]').forEach(warmImage);
}

export function initImagePreload(
  root: PreloadRoot = document,
  options: ImagePreloadOptions = {},
): ImagePreload {
  const margin = options.margin ?? '150% 0px 150% 0px';
  const saveData = options.saveData ?? prefersReducedData();
  const win = options.win ?? (typeof window !== 'undefined' ? window : undefined);
  const cleanups: (() => void)[] = [];
  let observer: IntersectionObserver | null = null;
  let started = false;
  let destroyed = false;

  const warmWithin = (container: ParentNode) => {
    warmImages(container);
  };

  const startObserver = () => {
    if (started || destroyed || saveData || typeof IntersectionObserver === 'undefined') return;
    started = true;

    const images = Array.from(root.querySelectorAll<HTMLImageElement>('img[loading="lazy"]'));
    if (images.length === 0) return;

    // Se observa el contenedor del obturador (no el <img> hijo), porque clip-path: inset(0% 0% 100% 0%)
    // sobre el padre recorta la caja visible del hijo a 0x0 en Chromium.
    const targets = new Map<Element, LazyImage[]>();
    for (const img of images) {
      const target = (typeof img.closest === 'function' ? img.closest('[data-reveal="shutter"]') : null) ?? img;
      const group = targets.get(target);
      if (group) group.push(img);
      else targets.set(target, [img]);
    }

    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const group = targets.get(entry.target);
          targets.delete(entry.target);
          observer?.unobserve(entry.target);
          group?.forEach(warmImage);
        }
      },
      { rootMargin: margin },
    );

    targets.forEach((_, target) => observer?.observe(target));
  };

  if (!saveData) {
    if (!win || root.readyState === 'complete') {
      startObserver();
    } else {
      const onReady = () => {
        win.removeEventListener('load', onReady);
        win.removeEventListener('scroll', onReady);
        startObserver();
      };
      win.addEventListener('load', onReady, { once: true });
      win.addEventListener('scroll', onReady, { once: true, passive: true });
      cleanups.push(() => {
        win.removeEventListener('load', onReady);
        win.removeEventListener('scroll', onReady);
      });
    }
  }

  // Precarga la sección destino al mostrar intención sobre un enlace de ancla interno.
  const anchors = root.querySelectorAll<HTMLAnchorElement>('a[href^="#"]');
  anchors.forEach((anchor) => {
    const warmAnchorTarget = () => {
      const href = anchor.getAttribute('href');
      if (!href || href.length <= 1) return;
      const target = root.querySelector(href);
      if (target) warmWithin(target);
    };

    anchor.addEventListener('click', warmAnchorTarget);
    cleanups.push(() => anchor.removeEventListener('click', warmAnchorTarget));

    if (!saveData) {
      anchor.addEventListener('mouseenter', warmAnchorTarget, { once: true });
      anchor.addEventListener('focus', warmAnchorTarget, { once: true });
      anchor.addEventListener('touchstart', warmAnchorTarget, { once: true, passive: true });
      cleanups.push(() => {
        anchor.removeEventListener('mouseenter', warmAnchorTarget);
        anchor.removeEventListener('focus', warmAnchorTarget);
        anchor.removeEventListener('touchstart', warmAnchorTarget);
      });
    }
  });

  return {
    warmWithin,
    destroy() {
      destroyed = true;
      observer?.disconnect();
      observer = null;
      cleanups.forEach((cleanup) => cleanup());
      cleanups.length = 0;
    },
  };
}
