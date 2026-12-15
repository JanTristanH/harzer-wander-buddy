export type AppAnnouncementInput = {
  title: string;
  message: string;
  mode: 'info' | 'recommended' | 'required';
  platform: 'ios' | 'android' | 'both' | null;
  targetVersion: string | null;
  storeUrl: string | null;
};

export type AppAnnouncement = AppAnnouncementInput & { revision: string };

export const appAnnouncementKey = ['appAnnouncement'] as const;
export const androidStoreUrl =
  'https://play.google.com/store/apps/details?id=de.nordpfadsolutions.harzerwanderbuddy';

function versionParts(value: string) {
  return /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(value)
    ? value.split('.').map(Number)
    : null;
}

export function isAppVersion(value: string) {
  return versionParts(value) !== null;
}

export function appliesToApp(
  announcement: AppAnnouncement,
  platform: string,
  installedVersion: string | null
) {
  if (announcement.mode === 'info') return true;
  if (
    (announcement.mode !== 'recommended' && announcement.mode !== 'required')
    || (platform !== 'ios' && platform !== 'android')
    || (announcement.platform !== 'both' && announcement.platform !== platform)
    || !announcement.storeUrl
    || !announcement.targetVersion
    || !installedVersion
  ) return false;

  const installed = versionParts(installedVersion);
  const target = versionParts(announcement.targetVersion);
  if (!installed || !target) return false;

  const differingPart = installed.findIndex((part, index) => part !== target[index]);
  return differingPart !== -1 && installed[differingPart] < target[differingPart];
}
