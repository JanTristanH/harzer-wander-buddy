import type { ViewInstance } from 'react-native';

type Listener = { onHero: (hero: ViewInstance) => void; onDisplay: () => void; onGone: () => void };

let listener: Listener | null = null;
let hero: ViewInstance | null = null;
let hidden = false;
const subscribers = new Set<() => void>();

function setHidden(next: boolean) {
  if (hidden === next) return;
  hidden = next;
  subscribers.forEach((notify) => notify());
}

/**
 * Lets Buddy walk from the launch picture into the welcome picture of the onboarding.
 * The welcome picture keeps its place but only starts once Buddy has arrived there.
 * Without a handoff it is just visible.
 */
export const launchHandoff = {
  /** Call before the welcome picture mounts, so it never shows up early. */
  start() {
    hero = null;
    setHidden(true);
  },
  /** The place is reported again here: it can be laid out before the listener exists. */
  listen(next: Listener) {
    listener = next;
    if (hero) next.onHero(hero);
  },
  reveal() {
    setHidden(false);
  },
  end() {
    listener = null;
    hero = null;
    setHidden(false);
  },
  isHeroHidden: () => hidden,
  subscribe(notify: () => void) {
    subscribers.add(notify);
    return () => { subscribers.delete(notify); };
  },
  heroLaidOut(view: ViewInstance | null) {
    if (!view) return;
    hero = view;
    listener?.onHero(view);
  },
  heroDisplayed() {
    listener?.onDisplay();
  },
  heroGone() {
    hero = null;
    listener?.onGone();
  },
};
