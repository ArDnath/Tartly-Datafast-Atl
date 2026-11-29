'use client';

import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  Children,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  createElement,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import './ScrollFloat.css';

gsap.registerPlugin(ScrollTrigger);

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export type ScrollFloatEffect = 'float' | 'flip' | 'scatter' | 'blur' | 'wave';
export type ScrollFloatSplit = 'chars' | 'words';
export type ScrollFloatDirection = 'up' | 'down';
export type ScrollFloatOrder = 'start' | 'end' | 'center' | 'edges' | 'random';
export type ScrollFloatTag = 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'span' | 'div';

export interface ScrollFloatProps {
  children: ReactNode;
  /** Applied to the heading/paragraph element so `aria-labelledby` can target it. */
  id?: string;
  as?: ScrollFloatTag;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  effect?: ScrollFloatEffect;
  splitBy?: ScrollFloatSplit;
  direction?: ScrollFloatDirection;
  order?: ScrollFloatOrder;
  fromColor?: string;
  animationDuration?: number;
  ease?: string;
  scrollStart?: string;
  scrollEnd?: string;
  stagger?: number;
  distance?: number;
  stretch?: number;
  containerClassName?: string;
  textClassName?: string;
  style?: CSSProperties;
}

const clampToScroll = (position: string) =>
  typeof position === 'string' && !position.startsWith('clamp(') ? `clamp(${position})` : position;

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);

const smoothstep = (from: number, to: number, value: number) => {
  const k = clamp01((value - from) / (to - from));
  return k * k * (3 - 2 * k);
};

const random = (index: number, salt: number) => {
  const value = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

const getDelays = (count: number, order: ScrollFloatOrder, stagger: number) => {
  const middle = (count - 1) / 2;
  const ranks = Array.from({ length: count }, (_, index) => {
    if (order === 'end') return count - 1 - index;
    if (order === 'center') return Math.abs(index - middle);
    if (order === 'edges') return middle - Math.abs(index - middle);
    return index;
  });

  if (order === 'random') {
    const shuffled = ranks.map((_, index) => index).sort((a, b) => random(a, 9) - random(b, 9));
    shuffled.forEach((target, rank) => {
      ranks[target] = rank;
    });
  }

  const first = Math.min(...ranks);
  return ranks.map(rank => (rank - first) * Math.max(0, stagger));
};

/** The full, unsplit text of a node tree — used for the screen-reader copy. */
function readText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(readText).join('');
  if (typeof node === 'object' && 'props' in node) {
    return readText((node as ReactElement<{ children?: ReactNode }>).props.children);
  }
  return '';
}

/**
 * One-shot text entrance, ported from React Bits (javascript + css variant) and
 * adapted to the landing design system. The type is inherited from the element
 * it wraps — pass the heading's own classes as `containerClassName`, so the
 * component never invents a scale, colour, or rhythm of its own.
 *
 * The pieces play once as the element scrolls into view, then hold: the
 * animation is not scrubbed to the scroll position, so the letters never track
 * or reverse when the page moves again.
 *
 * Plain text is split into letters or words; inline markup (a highlighted word,
 * a `<code>` token, a stack of lines) is kept intact and travels as one piece.
 * The visual copy is always `aria-hidden`, and a hidden, unsplit copy carries
 * the accessible name. Motion is built only on the client and only when the
 * visitor has not asked for reduced motion.
 */
export function ScrollFloat({
  children,
  id,
  as = 'h2',
  scrollContainerRef,
  effect = 'float',
  splitBy = 'chars',
  direction = 'up',
  order = 'start',
  fromColor = 'currentColor',
  animationDuration = 0.55,
  ease = 'power3.out',
  scrollStart = 'top bottom',
  scrollEnd = 'top 65%',
  stagger = 0.014,
  distance = 80,
  stretch = 2.1,
  containerClassName = '',
  textClassName = '',
  style,
}: ScrollFloatProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);

  const parts = useMemo(() => Children.toArray(children), [children]);
  const isPlainText = parts.every(part => typeof part === 'string' || typeof part === 'number');
  const text = isPlainText ? parts.join('') : null;
  const srText = useMemo(() => parts.map(readText).join(''), [parts]);

  const shiftColor = fromColor && fromColor !== 'currentColor' ? fromColor : null;
  const shiftStyle = useMemo<CSSProperties | undefined>(
    () =>
      shiftColor
        ? {
            color: `color-mix(in oklab, ${shiftColor} calc(var(--scroll-float-mix, 0) * 100%), currentColor)`,
          }
        : undefined,
    [shiftColor],
  );

  const content = useMemo<ReactNode>(() => {
    const renderText = (value: string, keyPrefix: string): ReactNode[] =>
      value.split(/(\s+)/).map((chunk, index) => {
        if (chunk.trim() === '') return chunk;
        return (
          <span className="scroll-float-word" key={`${keyPrefix}-${index}`}>
            {Array.from(chunk).map((char, charIndex) => (
              <span className="scroll-float-char" key={charIndex} style={shiftStyle}>
                {char}
              </span>
            ))}
          </span>
        );
      });

    if (text !== null) return renderText(text, 'text');

    const mixed: ReactNode[] = [];
    parts.forEach((part, index) => {
      if (typeof part === 'string' || typeof part === 'number') {
        mixed.push(...renderText(String(part), `text-${index}`));
        return;
      }
      mixed.push(
        <span className="scroll-float-piece" key={`piece-${index}`} style={shiftStyle}>
          {part}
        </span>,
      );
    });
    return mixed;
  }, [text, parts, shiftStyle]);

  useIsomorphicLayoutEffect(() => {
    const element = containerRef.current;
    const textElement = textRef.current;
    if (!element || !textElement) return undefined;
    if (scrollContainerRef && !scrollContainerRef.current) return undefined;

    const scroller = scrollContainerRef?.current || window;
    const selector =
      splitBy === 'words'
        ? '.scroll-float-word, .scroll-float-piece'
        : '.scroll-float-char, .scroll-float-piece';
    const pieces = element.querySelectorAll<HTMLElement>(selector);
    const targets: HTMLElement[] = pieces.length ? Array.from(pieces) : [textElement];

    const indexOf = new Map<HTMLElement, number>(targets.map((target, index) => [target, index]));
    const at = (fn: (index: number) => number) => (_index: number, target: HTMLElement) =>
      fn(indexOf.get(target) ?? 0);
    const middle = (targets.length - 1) / 2;
    const edge = (index: number) => (middle > 0 ? (index - middle) / middle : 0);
    const delays = getDelays(targets.length, order, stagger);
    const sign = direction === 'down' ? -1 : 1;
    const reach = Math.max(0, Number(distance) || 0) / 120;
    const squeeze = stretch > 0 ? stretch ** -0.43 : 1;
    const baseEase = gsap.parseEase(ease) || ((progress: number) => progress);
    const timing = (progress: number) => clamp01(baseEase(progress));
    const size = () => Number.parseFloat(getComputedStyle(textElement).fontSize) || 16;
    const swell = (progress: number) => {
      const t = timing(progress);
      return 1 - Math.cos(t * Math.PI * 2.5) * (1 - t) ** 2.6;
    };
    const sway = (progress: number) => {
      const t = timing(progress);
      return Math.sin(t * Math.PI * 2.5) * (1 - t) ** 2.6;
    };

    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timeline: gsap.core.Timeline | undefined;

    const build = () => {
      // One-shot entrance: the pieces play once as the element scrolls into
      // view and then hold. No scrub, so the text never tracks or reverses with
      // the scroll position.
      const track = gsap.timeline({
        scrollTrigger: {
          trigger: element,
          scroller,
          start: scrollStart,
          end: clampToScroll(scrollEnd),
          once: true,
          invalidateOnRefresh: true,
        },
      });
      timeline = track;

      const add = (fromVars: gsap.TweenVars, toVars: gsap.TweenVars) => {
        gsap.set(targets, { willChange: 'opacity, transform', ...fromVars });
        return track.fromTo(
          targets,
          { willChange: 'opacity, transform', ...fromVars },
          {
            duration: animationDuration,
            stagger: (index: number) => delays[index] || 0,
            ...toVars,
          },
          0,
        );
      };

      if (effect === 'flip') {
        add(
          {
            rotationX: -90 * sign,
            transformPerspective: () => size() * 4,
            transformOrigin: () => `50% 50% ${(-size() * 0.55 * reach).toFixed(2)}`,
            backfaceVisibility: 'hidden',
          },
          { ease, rotationX: 0 },
        );
        add({ opacity: 0 }, { ease: p => smoothstep(0.05, 0.55, timing(p)), opacity: 1 });
      } else if (effect === 'scatter') {
        add(
          {
            x: at(index => ((random(index, 1) * 2 - 1) * 1.3 - edge(index) * 0.9) * size() * reach),
            y: at(index => sign * (0.35 + random(index, 2)) * size() * 1.1 * reach),
            rotation: at(
              index => (random(index, 3) < 0.5 ? -1 : 1) * (40 + random(index, 4) * 120),
            ),
            scale: at(index => 0.35 + random(index, 5) * 0.9),
            transformOrigin: '50% 50%',
          },
          { ease, x: 0, y: 0, rotation: 0, scale: 1 },
        );
        add({ opacity: 0 }, { ease: p => smoothstep(0, 0.4, timing(p)), opacity: 1 });
      } else if (effect === 'blur') {
        add(
          {
            willChange: 'opacity, transform, filter',
            opacity: 0,
            y: () => sign * size() * 0.3 * reach,
            scale: 1.45,
            filter: () => `blur(${(size() * 0.2).toFixed(2)}px)`,
            transformOrigin: '50% 50%',
          },
          { ease, opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' },
        );
      } else if (effect === 'wave') {
        add(
          {
            yPercent: 120 * reach * sign,
            scaleY: stretch,
            scaleX: squeeze,
            transformOrigin: sign > 0 ? '50% 100%' : '50% 0%',
          },
          { ease: swell, yPercent: 0, scaleY: 1, scaleX: 1 },
        );
        add({ rotation: 0 }, { ease: sway, rotation: -16 * sign });
        add({ opacity: 0 }, { ease: p => clamp01(timing(p) * 2.5), opacity: 1 });
      } else {
        add(
          {
            opacity: 0,
            yPercent: 120 * reach * sign,
            scaleY: stretch,
            scaleX: squeeze,
            transformOrigin: sign > 0 ? '50% 0%' : '50% 100%',
          },
          { ease, opacity: 1, yPercent: 0, scaleY: 1, scaleX: 1 },
        );
      }

      if (shiftColor) {
        add(
          { '--scroll-float-mix': 1 },
          { ease: p => smoothstep(0.5, 1, timing(p)), '--scroll-float-mix': 0 },
        );
      }
    };

    const clear = () => {
      if (timeline) {
        (timeline as gsap.core.Timeline & { scrollTrigger?: ScrollTrigger }).scrollTrigger?.kill();
        timeline.kill();
        timeline = undefined;
      }
      gsap.killTweensOf(targets);
      gsap.set(targets, { clearProps: 'transform,opacity,willChange' });
    };

    const apply = () => {
      clear();
      if (!query.matches) build();
    };

    apply();
    query.addEventListener('change', apply);

    return () => {
      query.removeEventListener('change', apply);
      clear();
    };
  }, [
    scrollContainerRef,
    text,
    effect,
    splitBy,
    direction,
    order,
    shiftColor,
    animationDuration,
    ease,
    scrollStart,
    scrollEnd,
    stagger,
    distance,
    stretch,
  ]);

  const className =
    `scroll-float ${effect === 'float' ? '' : 'scroll-float--open'} ${containerClassName}`
      .trim()
      .replace(/\s+/g, ' ');

  return createElement(
    as,
    { ref: containerRef, id, className, style },
    createElement('span', { className: 'scroll-float-sr', key: 'sr' }, srText),
    createElement(
      'span',
      {
        ref: textRef,
        'aria-hidden': true,
        className: `scroll-float-text ${textClassName}`.trim(),
        key: 'visual',
      },
      content,
    ),
  );
}

export default ScrollFloat;
