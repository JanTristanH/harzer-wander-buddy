import { createContext, useContext } from 'react';

import type { Stampbox } from '@/lib/api';

/** `others`: only booklets outside the primary one were chosen; their stamps are already being saved. */
export type BookletChoice = 'primary' | 'others' | 'cancelled';

export type BookletChoiceValue = {
  /** False with a single booklet: stamping then needs no question. */
  hasChoice: boolean;
  /**
   * Asks for the booklets to stamp and saves the stamps outside the primary booklet.
   * On `primary` the caller stamps the primary booklet as usual.
   */
  chooseBooklets(stamps: readonly Stampbox[]): Promise<BookletChoice>;
};

export const BookletChoiceContext = createContext<BookletChoiceValue>({
  hasChoice: false, chooseBooklets: async () => 'primary',
});

export function useBookletChoice() { return useContext(BookletChoiceContext); }
