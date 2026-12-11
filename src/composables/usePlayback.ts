import type { ConcreteEffect, PlayerSettings } from '../../shared/types';

/** Resolves "random" to a concrete effect from the allowed list. */
export function pickEffect(transition: PlayerSettings['transition'], previous?: ConcreteEffect): ConcreteEffect {
  if (transition.effect !== 'random') return transition.effect;
  const pool = transition.randomEffects.length ? transition.randomEffects : (['crossfade'] as ConcreteEffect[]);
  if (pool.length === 1) return pool[0];
  // Avoid the same effect twice in a row
  const choices = pool.filter((e) => e !== previous);
  return choices[Math.floor(Math.random() * choices.length)];
}

function animate(el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions): Promise<void> {
  if (typeof el.animate !== 'function') return Promise.resolve();
  const anim = el.animate(frames, { fill: 'both', ...options });
  return anim.finished.then(
    () => undefined,
    () => undefined,
  );
}

function reset(el: HTMLElement) {
  if (typeof el.getAnimations === 'function') {
    // Only end our own transitions, not Ken Burns on child elements
    for (const a of el.getAnimations()) a.cancel();
  }
  el.style.opacity = '';
  el.style.transform = '';
}

/**
 * Transition between two layers with the Web Animations API.
 * incoming is shown on top, outgoing is hidden at the end.
 */
export async function runTransition(
  effect: ConcreteEffect,
  incoming: HTMLElement,
  outgoing: HTMLElement | null,
  durationMs: number,
): Promise<void> {
  reset(incoming);
  incoming.style.zIndex = '2';
  incoming.style.visibility = 'visible';
  if (outgoing) {
    reset(outgoing);
    outgoing.style.zIndex = '1';
  }

  const d = Math.max(0, durationMs);
  const ease = 'cubic-bezier(0.45, 0, 0.25, 1)';

  if (d > 0 && effect !== 'none') {
    switch (effect) {
      case 'crossfade':
        await animate(incoming, [{ opacity: 0 }, { opacity: 1 }], { duration: d, easing: 'ease-in-out' });
        break;
      case 'fade-black':
        if (outgoing) {
          await animate(outgoing, [{ opacity: 1 }, { opacity: 0 }], { duration: d / 2, easing: 'ease-in' });
        }
        await animate(incoming, [{ opacity: 0 }, { opacity: 1 }], { duration: outgoing ? d / 2 : d, easing: 'ease-out' });
        break;
      case 'slide-left':
      case 'slide-right': {
        const dir = effect === 'slide-left' ? 1 : -1;
        await Promise.all([
          animate(incoming, [{ transform: `translateX(${dir * 100}%)` }, { transform: 'translateX(0)' }], { duration: d, easing: ease }),
          outgoing
            ? animate(outgoing, [{ transform: 'translateX(0)' }, { transform: `translateX(${-dir * 100}%)` }], { duration: d, easing: ease })
            : Promise.resolve(),
        ]);
        break;
      }
      case 'zoom':
        await Promise.all([
          animate(
            incoming,
            [
              { opacity: 0, transform: 'scale(1.18)' },
              { opacity: 1, transform: 'scale(1)' },
            ],
            { duration: d, easing: ease },
          ),
          outgoing
            ? animate(
                outgoing,
                [
                  { opacity: 1, transform: 'scale(1)' },
                  { opacity: 0, transform: 'scale(0.92)' },
                ],
                { duration: d, easing: ease },
              )
            : Promise.resolve(),
        ]);
        break;
    }
  }

  reset(incoming);
  if (outgoing) {
    reset(outgoing);
    outgoing.style.visibility = 'hidden';
    outgoing.style.zIndex = '0';
  }
}
