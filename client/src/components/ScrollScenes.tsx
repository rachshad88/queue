import { Fragment, useEffect, useState, type CSSProperties, type RefObject } from 'react';

/*
 * Scroll-linked motion for the public landing page.
 *
 * Every element marked `data-scene` gets two custom properties written on it while the page scrolls:
 * `--p`, its progress from 0 to 1, and `--e`, the same eased out. CSS turns them into motion, so the
 * scenes scrub back and forth with the scroll. Progress glides toward the scroll position instead of
 * jumping to it, which is what makes a flick of the wheel feel smooth. Modes:
 *  - enter:   from the element's top touching the bottom of the screen until it is 35% from the top.
 *  - exit:    from the element's top reaching the nav until its bottom does.
 *  - pin:     a tall section with a sticky stage: 0 when it reaches the nav, 1 when it starts to leave.
 *
 * An element marked `data-crawl` (the news ticker) drifts sideways on its own; scrolling pushes it
 * faster in the direction of the scroll and leans it over.
 *
 * Scene elements must not be transformed themselves (their children are): positions are measured
 * from the layout once, and again whenever the page changes size, never per frame.
 */

type Mode = 'enter' | 'exit' | 'pin';
type Scene = { el: HTMLElement; mode: Mode; top: number; height: number; shown: number; written: number };
type Crawl = { el: HTMLElement; x: number; half: number };

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const easeOut = (t: number): number => 1 - (1 - t) ** 3;

export function useScrollScenes(rootRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let scenes: Scene[] = [];
    let crawls: Crawl[] = [];
    let nav = 0;
    let viewport = window.innerHeight;

    const measure = (): void => {
      nav = parseFloat(getComputedStyle(root).getPropertyValue('--nav-h')) || 0;
      viewport = window.innerHeight;
      const known = new Map(scenes.map((s) => [s.el, s]));
      scenes = [...root.querySelectorAll<HTMLElement>('[data-scene]')].map((el) => {
        const rect = el.getBoundingClientRect();
        const previous = known.get(el);
        return { el, mode: el.dataset.scene as Mode, top: rect.top + window.scrollY, height: rect.height, shown: previous?.shown ?? -1, written: previous?.written ?? -1 };
      });
      const knownCrawls = new Map(crawls.map((c) => [c.el, c]));
      crawls = [...root.querySelectorAll<HTMLElement>('[data-crawl]')].map((el) => {
        // JavaScript moves the ticker from here on; the CSS animation is only the fallback.
        el.style.animation = 'none';
        return { el, x: knownCrawls.get(el)?.x ?? 0, half: el.scrollWidth / 2 };
      });
    };

    const goal = (scene: Scene, y: number): number => {
      const top = scene.top - y;
      if (scene.mode === 'enter') {
        return clamp01((viewport - top) / (viewport * 0.65));
      }
      if (scene.mode === 'exit') {
        return clamp01((nav - top) / Math.max(1, scene.height));
      }
      return clamp01((nav - top) / Math.max(1, scene.height - (viewport - nav)));
    };

    let lastY = window.scrollY;
    let lastTime = performance.now();
    let velocity = 0;
    let frame = 0;

    const tick = (now: number): void => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const y = window.scrollY;
      const still = reduced.matches;
      // Scroll speed in px/s, smoothed so the ticker eases in and out of a push.
      velocity += ((y - lastY) / dt - velocity) * Math.min(1, dt * 7);
      lastY = y;
      const follow = 1 - Math.exp(-dt * 10);

      for (const scene of scenes) {
        // With reduced motion every scene sits at rest: fully in, and not yet leaving.
        const target = still ? (scene.mode === 'exit' ? 0 : 1) : goal(scene, y);
        scene.shown = scene.shown < 0 || still ? target : scene.shown + (target - scene.shown) * follow;
        if (Math.abs(scene.shown - target) < 0.0005) {
          scene.shown = target;
        }
        if (Math.abs(scene.shown - scene.written) > 0.0003) {
          scene.el.style.setProperty('--p', scene.shown.toFixed(4));
          scene.el.style.setProperty('--e', easeOut(scene.shown).toFixed(4));
          scene.written = scene.shown;
        }
      }

      for (const crawl of crawls) {
        if (still || crawl.half === 0) {
          continue;
        }
        const speed = crawl.half / 42 + velocity * 0.45;
        crawl.x -= speed * dt;
        if (crawl.x <= -crawl.half) {
          crawl.x += crawl.half;
        } else if (crawl.x > 0) {
          crawl.x -= crawl.half;
        }
        const lean = Math.max(-16, Math.min(16, velocity * -0.012));
        crawl.el.style.transform = `translate3d(${crawl.x.toFixed(2)}px, 0, 0) skewX(${lean.toFixed(2)}deg)`;
      }
      frame = requestAnimationFrame(tick);
    };

    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(root);
    window.addEventListener('resize', measure);
    void document.fonts?.ready.then(measure);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [rootRef]);
}

/** The id of the section crossing the middle of the screen, from the given list. */
export function useActiveSection(ids: string[]): string {
  const [active, setActive] = useState(ids[0]);
  const key = ids.join(',');
  useEffect(() => {
    if (!('IntersectionObserver' in window)) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActive(entry.target.id);
          }
        }
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    for (const id of key.split(',')) {
      const element = document.getElementById(id);
      if (element) {
        observer.observe(element);
      }
    }
    return () => observer.disconnect();
  }, [key]);
  return active;
}

type Vars = CSSProperties & Record<`--${string}`, number>;

/** Text split into words that rise out of a mask one after another, scrubbed by the enclosing scene. */
export function Words({ text }: { text: string }) {
  const words = text.split(' ');
  return (
    <>
      {words.map((word, index) => (
        <Fragment key={index}>
          <span className="w" style={{ '--i': index } as Vars}><span>{word}</span></span>
          {index < words.length - 1 && ' '}
        </Fragment>
      ))}
    </>
  );
}

/** Text split into letters that drop in one by one when the page opens. Screen readers get the plain text. */
export function Letters({ text }: { text: string }) {
  let count = 0;
  const words = text.split(' ');
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((word, w) => (
          <Fragment key={w}>
            {/* A word never breaks between its letters. */}
            <span className="word">
              {word.split('').map((letter, index) => (
                <span key={index} className="ch" style={{ '--n': count++ } as Vars}>{letter}</span>
              ))}
            </span>
            {w < words.length - 1 && ' '}
          </Fragment>
        ))}
      </span>
    </>
  );
}
