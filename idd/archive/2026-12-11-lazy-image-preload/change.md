# lazy-image-preload

## Intent and acceptance

Evitar que las imágenes diferidas de Ospec, proyectos y sitios de clientes esperen a terminar la animación shutter para empezar a descargarse, precargándolas por proximidad e intención de ancla sin bloquear la carga inicial y reservando el espacio de la lámina de Ospec en móvil

Acceptance: En la home y páginas de proyecto las imágenes diferidas conservan loading='lazy' y fetchpriority='low' en el HTML, la lámina de Ospec mantiene su caja cuadrada antes de cargar sin colapsar a 0x0 en móvil, un IntersectionObserver con margen amplio (150%) tras load y los enlaces internos promueven las imágenes cercanas a eager con decode() respetando saveData, reveal.ts promueve las imágenes al revelar sin esperar a que acabe clip-path, y pnpm test:run pasa

## Request and answers

<!-- ospec:log:start -->
Request (2026-12-11T14:57:20.252Z):

> es posible hacer que la carga de las imagenes de la sección de ospec-workflow y las otras, se carguen de forma diferida, pero que se carguen antes de verlas?, me explico, cuando entras a la web las imagenes no se ven, quiero que lo que se ve al principio no quede bloqueado por la descarga de imagenes, pero luego de forma lazy se carguen antes de verlas, porque ahora hay una carga de la imagen al verla y tarda un poco, la idea es hacerla de la manera correcta | la opcion 2
<!-- ospec:log:end -->

## Plan

<!-- ospec:plan:start -->
- Files: `src/__tests__/astro6-build.test.ts`, `src/__tests__/global-css.test.ts`, `src/__tests__/imagePreload.test.ts`, `src/__tests__/reveal.test.ts`, `src/components/CommonScripts.astro`, `src/components/OspecSection.astro`, `src/components/ProjectPage.astro`, `src/components/ProjectsSection.astro`, `src/styles/global.css`, `src/utils/imagePreload.ts`, `src/utils/reveal.ts`
<!-- ospec:plan:end -->

## Decisions

<!-- ospec:decisions:start -->
- Todas las imágenes diferidas de la home y de los sitios en ProjectPage conservan loading='lazy' y decoding='async' en HTML y añaden fetchpriority='low' para no competir con fuentes, CSS ni primer pintado.
- La caja .ospec__plate > div fija width: 100%, max-width: min(100%, 76svh), aspect-ratio: 1 y overflow: clip para evitar el colapso a 0x0 en móvil antes de cargar la imagen.
- Un módulo dedicado src/utils/imagePreload.ts observa los contenedores de imágenes diferidas con rootMargin 150% tras el evento load, y escucha intención sobre anclas internas (mouseenter, focus, touchstart, click), promoviendo cada imagen a loading='eager' con fetchPriority='low' y llamando a decode().
- Con navigator.connection.saveData activo se omite la precarga especulativa por proximidad y hover, manteniendo el calentamiento explícito al hacer click en un ancla y al revelar en reveal.ts.
- Al revelar una pieza en src/utils/reveal.ts se promueven inmediatamente las imágenes con loading='lazy' de su interior para que la animación clip-path del obturador nunca bloquee el inicio de la descarga en Chromium.
- Prior decision (memory): Optimización de rendimiento del portfolio: sin GSAP, imágenes AVIF, serpiente con tablas -> idd/archive/2026-11-12-perf-optimization/change.md: current
<!-- ospec:decisions:end -->

## Evidence

<!-- ospec:evidence:start -->
- ev-1: repro-run-pair for repro-test (2026-12-11T14:59:13.614Z)
- ev-2: check-run for checks-pass (2026-12-11T14:59:48.004Z)
- ev-3: living-doc-current for living-doc (2026-12-11T15:00:20.562Z)
<!-- ospec:evidence:end -->
