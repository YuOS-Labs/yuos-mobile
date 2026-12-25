/**
 * Motion design tokens — single source of truth for animation timing.
 *
 * Rationale:
 * - Micro-interactions live in the 90–220ms range. Anything above ~300ms
 *   reads as sluggish.
 * - `Easing.linear` and `Easing.inOut(Easing.ease)` are the two biggest
 *   sources of "cheap" looking motion. Prefer the spring presets, or the
 *   `standard` bezier which approximates the iOS/Material system curve.
 * - Spring presets are deliberately over-damped: system UI rarely bounces.
 *   `pop` is the exception, and only ever moves something small.
 */
import { Easing, withSpring, withTiming, type WithSpringConfig } from 'react-native-reanimated';

/** Durations in milliseconds. */
export const DURATION = {
  /** Colour / border feedback that must feel instantaneous. */
  instant: 90,
  /** Fades, press states. */
  fast: 150,
  /** Standard micro-interaction. */
  base: 220,
  /** Screen-level transitions. */
  slow: 320,
} as const;

export const EASING = {
  /** Approximates the iOS / Material standard curve. */
  standard: Easing.bezier(0.2, 0, 0, 1),
  // Expressed as explicit beziers rather than `Easing.out(Easing.cubic)` so
  // this module stays loadable under Reanimated's Jest mock, which only
  // implements `Easing.bezier`.
  /** ease-out-cubic */
  decelerate: Easing.bezier(0.215, 0.61, 0.355, 1),
  /** ease-in-cubic */
  accelerate: Easing.bezier(0.55, 0.055, 0.675, 0.19),
  /** ease-out-quint: a fast start and a long, soft landing. Fades, rises, drawn lines. */
  out: Easing.bezier(0.22, 1, 0.36, 1),
} as const;

export const SPRING = {
  /** Press scale — fast, firm, no bounce. */
  press: { damping: 26, stiffness: 380, mass: 0.6 } as WithSpringConfig,
  /** General UI: entrances, layout reflow. */
  default: { damping: 24, stiffness: 280, mass: 1 } as WithSpringConfig,
  /** Large surfaces: sheets, modals. */
  gentle: { damping: 30, stiffness: 220, mass: 1 } as WithSpringConfig,
  /** Markers and thumbs that follow a tap: the leading edge, then the trailing one. */
  lead: { damping: 38, stiffness: 620, mass: 1 } as WithSpringConfig,
  trail: { damping: 31, stiffness: 320, mass: 1 } as WithSpringConfig,
  /** Things that appear under the finger and overshoot a little: icons, badges, checks. */
  pop: { damping: 18, stiffness: 420, mass: 0.8 } as WithSpringConfig,
} as const;

/** Scale applied to pressable elements while held. */
export const PRESS_SCALE = 0.97;

export const timing = (value: number, duration: number = DURATION.base) =>
  withTiming(value, { duration, easing: EASING.standard });

export const spring = (value: number, config: WithSpringConfig = SPRING.default) =>
  withSpring(value, config);
