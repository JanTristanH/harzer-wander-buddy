import type { Stampbox } from '@/lib/api';

export type GettingStartedProps = {
  owner: string;
  stamps: Stampbox[];
  onOpen: (id: string) => void;
};

// The browser checklist is only available on web.
export function GettingStarted(_props: GettingStartedProps) {
  return null;
}
