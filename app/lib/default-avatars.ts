const BEAR = 'b0a7a5e0-5b1d-4c1e-9d3a-000000000001';
const FOX = 'b0a7a5e0-5b1d-4c1e-9d3a-000000000002';
const LYNX = 'b0a7a5e0-5b1d-4c1e-9d3a-000000000003';

const attachmentPath = (id: string) => `/odata/v2/api/Attachments/${id}/content`;

/** Shared server images (backend/hwb/srv/default-avatars.js); others see them without a review. */
export const DEFAULT_AVATAR_PICTURES: Record<string, string> = {
  bear: attachmentPath(BEAR),
  fox: attachmentPath(FOX),
  lynx: attachmentPath(LYNX),
};
