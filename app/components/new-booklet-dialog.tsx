import { useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import React, { useState } from 'react';

import { BookletNameDialog } from '@/components/booklet-name-dialog';
import { createStampBooklet } from '@/lib/api';
import { useAuthorizedRequest } from '@/lib/queries';

export const MAX_BOOKLETS = 10;

/** Creates a further booklet. Mount it only while open: every opening stands for one new booklet. */
export function NewBookletDialog({ canBePrimary = true, onCancel, onCreated }: {
  canBePrimary?: boolean;
  onCancel: () => void;
  /** Called once the lists of booklets include the new one. */
  onCreated: (id: string) => void;
}) {
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  // Kept across retries, so a lost response cannot create the booklet twice.
  const [id] = useState(() => Crypto.randomUUID());
  return (
    <BookletNameDialog canBePrimary={canBePrimary} onCancel={onCancel} onSave={async (name, isPrimary) => {
      await authorizedRequest((token) => createStampBooklet(token, { ID: id, name, isPrimary }));
      // A new primary booklet changes progress everywhere.
      await queryClient.invalidateQueries(isPrimary ? undefined : { queryKey: ['stamp-booklets'] });
      onCreated(id);
    }} />
  );
}
