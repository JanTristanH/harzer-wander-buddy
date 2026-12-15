import { matchesVersionRange } from '@/lib/version-range';

export type AppUpdatePromptMode = 'optional' | 'required';
export type AppUpdatePromptPlatform = 'all' | 'ios' | 'android';

export type AppUpdatePromptInput = {
  title: string;
  message: string;
  imageUrl: string | null;
  actionUrl: string;
  actionLabel: string | null;
  platform: AppUpdatePromptPlatform;
  versionRange: string | null;
  mode: AppUpdatePromptMode;
  active: boolean;
};

export type AppUpdatePrompt = Omit<AppUpdatePromptInput, 'active'> & {
  ID: string;
  modifiedAt: string | null;
  active?: boolean;
};

export const appUpdatePromptsKey = ['appUpdatePrompts'] as const;
export const adminAppUpdatePromptsKey = ['adminAppUpdatePrompts'] as const;
export const defaultUpdateActionLabel = 'Jetzt aktualisieren';

/** Changes whenever an admin edits the prompt, so a dismissed prompt reappears after edits. */
export function updatePromptRevision(prompt: Pick<AppUpdatePrompt, 'ID' | 'modifiedAt'>) {
  return `${prompt.ID}:${prompt.modifiedAt ?? ''}`;
}

export function appliesToInstallation(
  prompt: AppUpdatePrompt,
  platform: string,
  installedVersion: string | null | undefined
) {
  if (platform !== 'ios' && platform !== 'android') return false;
  if (prompt.platform !== 'all' && prompt.platform !== platform) return false;
  if (prompt.mode !== 'optional' && prompt.mode !== 'required') return false;
  if (!prompt.actionUrl) return false;
  // A targeted prompt needs a known version; an unrestricted one applies to every installation.
  if (prompt.versionRange?.trim() && !installedVersion) return false;
  return matchesVersionRange(prompt.versionRange, installedVersion);
}

/** Required prompts win; otherwise the newest optional prompt the user has not dismissed. */
export function selectUpdatePrompt(
  prompts: readonly AppUpdatePrompt[],
  platform: string,
  installedVersion: string | null | undefined,
  dismissedRevisions: ReadonlySet<string>
) {
  const newestFirst = prompts
    .filter(prompt => appliesToInstallation(prompt, platform, installedVersion))
    .sort((left, right) => (right.modifiedAt ?? '').localeCompare(left.modifiedAt ?? ''));
  return newestFirst.find(prompt => prompt.mode === 'required')
    ?? newestFirst.find(prompt => !dismissedRevisions.has(updatePromptRevision(prompt)))
    ?? null;
}
