import { randomUUID } from 'expo-crypto';
import { regularStampCounts } from '@/lib/stamp-catalog';
import { comparisonProgress, computeCompletionPercent, progressFromCounts } from '@/lib/stamp-progress';
import { normalizeRoleTokens } from '@/lib/admin-access';
import type { AppAnnouncement, AppAnnouncementInput } from '@/lib/app-announcement';
import type { AppUpdatePrompt, AppUpdatePromptInput } from '@/lib/app-update-prompt';
import { appConfig } from '@/lib/config';
import { isDriveTravelMode, isTourElevationIncomplete } from '@/lib/tour-elevation';
import { assertLiveBackend, isStaticWebsite, loadStaticCatalogue, staticStampboxes } from '@/lib/static-website';
import { prepareProfileImageForUpload, type UploadableImage } from '@/lib/image-upload';
import {
  getAuthScopeKey,
  getODataEtagInvalidationSeq,
  getODataEtagScopeGeneration,
  invalidateUnauthorizedAuthToken,
  isODataEtagScopeGenerationCurrent,
  odataEtagCache,
  PUBLIC_ETAG_SCOPE,
} from '@/lib/odata-etag-cache';
import { splitStartPin, startPinId } from '@/lib/start-pin';
import { jwtDecode } from 'jwt-decode';
import buildODataQuery, { type QueryOptions } from 'odata-query';
import type { BadgeAlbum, BadgeSelection } from '@/lib/badge-types';
import { MAX_DETAIL_VISITS } from '@/lib/visit-count-cache';
import type { StampingFeedback } from '@/lib/stamping-feedback';

export async function fetchStampingFeedback(token: string, visitIds: string[]): Promise<StampingFeedback> {
  const payload = await mutateOData<unknown>(token, buildUrl('getStampingFeedback'), {
    method: 'POST', body: JSON.stringify({ visitIds }),
  });
  const raw = parseActionStringResult(payload);
  if (!raw) throw new Error('Der Fortschritt konnte nicht geladen werden.');
  const feedback = JSON.parse(raw) as StampingFeedback;
  if (!Array.isArray(feedback.visitIds) || !Array.isArray(feedback.newBadges) ||
      !Array.isArray(feedback.places) || !Number.isInteger(feedback.visitCount) ||
      !Number.isInteger(feedback.beforeCount) || !Number.isInteger(feedback.afterCount)) {
    throw new Error('Der Fortschritt konnte nicht bestätigt werden.');
  }
  return feedback;
}

export async function fetchBadgeAlbum(token: string, userId?: string): Promise<BadgeAlbum> {
  const parameters = userId ? `userId='${escapeODataString(userId)}'` : 'userId=null';
  const payload = await fetchOData<unknown>(token, buildUrl(`getBadgeAlbum(${parameters})`));
  const raw = parseActionStringResult(payload);
  if (!raw) throw new Error('Das Abzeichenalbum konnte nicht geladen werden.');
  return JSON.parse(raw) as BadgeAlbum;
}

export async function saveBadgeProfile(token: string, selection: BadgeSelection): Promise<BadgeAlbum> {
  const payload = await mutateOData<unknown>(token, buildUrl('saveBadgeProfile'), {
    method: 'POST', body: JSON.stringify(selection),
  });
  const raw = parseActionStringResult(payload);
  if (!raw) throw new Error('Die Auswahl konnte nicht gespeichert werden.');
  return JSON.parse(raw) as BadgeAlbum;
}

export type StampedUser = {
  ID: string;
  name?: string;
  picture?: string;
};

export type StampNotice = {
  ID: string;
  kind: 'closure' | 'defect' | 'info';
  message: string;
  source: 'official' | 'community';
  sourceUrl?: string;
  checkedAt?: string;
  reviewedAt?: string;
};

export type StampNoticeReport = StampNotice & {
  stamp_ID: string;
  stamp?: { number: string; name: string };
  status: 'pending' | 'approved' | 'rejected' | 'resolved' | 'removed';
  createdAt: string;
};
export type NoticeSyncResult = {
  preview: boolean;
  sourceUrl: string;
  checkedAt: string;
  matched: { stamp_ID: string; stampName: string; kind: string; message: string }[];
  unmatched: { message: string }[];
  retainedPrevious?: boolean;
};

export type StampPhoto = { url: string; caption?: string };

export type Stampbox = {
  stampType?: 'regular' | 'special';
  catalogKey?: string;
  themeKeys?: string;
  sourceUrl?: string;
  sourceCheckedAt?: string;
  locationStatus?: string;
  availability?: string;
  identityStatus?: string;
  activeNotices?: string;
  ID: string;
  number: string;
  orderBy?: string;
  name: string;
  description?: string;
  heroImageUrl?: string;
  image?: string;
  imageCaption?: string;
  /** Own photos after the title photo, in order. Undefined when they were not loaded. */
  photos?: StampPhoto[];
  validFrom?: string;
  validTo?: string;
  latitude?: number;
  longitude?: number;
  hasVisited?: boolean;
  /** Number of the current user's own visits; lets the detail skeleton reserve one row per visit. */
  myVisitCount?: number;
  groupSize?: number;
  totalGroupStampings?: number;
  stampedUsers?: string | (string | StampedUser)[];
  stampedUserIds?: string | string[];
};

export type AdminStampboxMutationInput = {
  name: string;
  description?: string;
  heroImageUrl?: string;
  imageCaption?: string;
  /** Replaces all photos after the title photo; omit to keep the stored ones. */
  photos?: StampPhoto[];
  validFrom?: string;
  validTo?: string;
  latitude: number;
  longitude: number;
  number?: string;
  orderBy?: string;
};

export type AdminParkingSpotMutationInput = {
  name: string;
  description?: string;
  image?: string;
  latitude: number;
  longitude: number;
};

export type StampboxFetchMode =
  | 'default'
  | 'validToday'
  | 'all'
  | 'visited'
  | 'open'
  | 'relocated';

type ODataCollection<T> = {
  value?: T[];
};

type LegacyQueryEntry = [string, string | number | boolean | undefined];
type ODataQuery = Partial<QueryOptions<unknown>>;
type QueryInput = LegacyQueryEntry[] | ODataQuery;
type ODataServiceSegment = 'api' | 'public';

type NeighborStampRow = {
  ID: string;
  NeighborsID: string;
  NeighborsNumber?: string;
  distanceKm?: number;
  neighborStamp?: Pick<Stampbox, 'ID' | 'number' | 'activeNotices' | 'name' | 'heroImageUrl' | 'image' | 'imageCaption'>;
};

type NeighborParkingRow = {
  ID: string;
  NeighborsID: string;
  distanceKm?: number;
  neighborParking?: Pick<ParkingSpot, 'ID' | 'name'>;
};

type TravelTimeRow = {
  ID: string;
  positionString?: string;
  name?: string;
  toPoiType?: string;
  fromPoi?: string;
  toPoi?: string;
  durationSeconds?: number;
  distanceMeters?: number;
  travelMode?: string;
  elevationGain?: number;
  elevationLoss?: number;
  source?: string | null;
};

type TourStartRow = { tour_ID?: string; latitude?: number | string; longitude?: number | string; legs?: string | null };

type TourPathRow = {
  tour_ID?: string;
  travelTime_ID?: string;
  rank?: number | string;
  travelTime?: TravelTimeRow;
};

type TourRow = {
  ID: string;
  previewSvg?: string;
  previewImageVersion?: string | null;
  name?: string;
  distance?: number | string;
  duration?: number | string;
  stampCount?: number | string;
  newStampCountForUser?: number | string;
  idListTravelTimes?: string;
  totalElevationGain?: number | string;
  totalElevationLoss?: number | string;
  elevationIncomplete?: boolean | null;
  createdBy?: string;
  creator?: {
    ID?: string;
    name?: string;
    picture?: string;
  };
  createdAt?: string;
  groupFilterStampings?: string;
  AverageGroupStampings?: number | string;
};

type PointOfInterestRow = {
  ID: string;
  name?: string;
  poiType?: string;
  stampNumber?: string;
  orderBy?: string;
  latitude?: number | string;
  longitude?: number | string;
  heroImageUrl?: string;
  imageCaption?: string;
  description?: string;
};

export type ParkingSpot = {
  ID: string;
  name?: string;
  description?: string;
  image?: string;
  latitude?: number;
  longitude?: number;
};

type Stamping = {
  ID: string;
  pendingSync?: boolean;
  visitedAt?: string;
  createdAt?: string;
  createdBy?: string;
  stamp_ID?: string;
  stamp?: Pick<Stampbox, 'ID' | 'number' | 'name'>;
};

export type VisitStamping = Stamping;

/** One of a hiker's own stamp booklets. Only the primary one counts for progress. */
export type StampBooklet = {
  ID: string;
  name: string;
  isPrimary: boolean;
  visitedCount: number;
  totalCount: number;
  firstVisitAt?: string | null;
  lastVisitAt?: string | null;
};

/** A further booklet, own or of a friend, that can join the hiking group. */
export type GroupBooklet = {
  ID: string;
  name: string;
  ownerId: string;
  visitedCount: number;
  totalCount: number;
};

export type StampNote = {
  ID: string;
  stamp_ID?: string;
  note: string;
  createdBy?: string;
  createdAt?: string;
  modifiedAt?: string;
};

export type MyFriend = {
  ID: string;
  name?: string;
  picture?: string;
  FriendshipID?: string;
  status?: 'pending' | 'accepted';
  isAllowedToStampForMe?: boolean;
  isAllowedToStampForFriend?: boolean;
};

type User = {
  ID: string;
  name?: string;
  picture?: string;
  isFriend?: boolean;
  onboardingCompleted?: boolean;
  roles?: string | string[];
  friends?: User[];
  Friends?: User[];
};

type Attachment = {
  ID: string;
  url?: string;
  filename?: string;
  mimeType?: string;
};

type StampFriendVisitRow = {
  friendId: string;
  name?: string;
  picture?: string;
  stampingId?: string;
  visitedAt?: string | null;
  createdAt?: string | null;
  timestamp?: string | null;
};

type UserProgressRow = {
  id?: string;
  userId?: string;
  ID?: string;
  visitedCount?: number | string | null;
  completionPercent?: number | string | null;
  stampCount?: number | string | null;
  totalGroupStampings?: number | string | null;
};

type PendingFriendshipRequest = {
  ID: string;
  fromUser_ID?: string;
  toUser_ID?: string;
  outgoingFriendship_ID?: string;
  fromUser?: User;
  toUser?: User;
};

type FriendshipRecord = {
  ID: string;
  fromUser_ID?: string;
  toUser_ID?: string;
  toUser?: User;
};

export type ProfileOverviewData = {
  name: string;
  picture?: string;
  visitedCount: number;
  totalCount: number;
  openCount: number;
  completionPercent: number;
  friendCount: number;
  collectorSinceYear: number | null;
  latestVisits: ProfileVisitEntry[];
  stampings: ProfileVisitEntry[];
  featuredFriend: {
    id: string;
    name: string;
    picture?: string;
    visitedCount: number | null;
    completionPercent: number | null;
  } | null;
  friends: {
    id: string;
    name: string;
    picture?: string;
    progressUnavailable?: boolean;
    visitedCount: number;
    completionPercent: number;
  }[];
  stamps: Stampbox[];
  achievements: {
    id: string;
    label: string;
    value: string;
  }[];
};

export type ProfileVisitEntry = {
  id: string;
  stampId: string;
  stampNumber?: string;
  stampName: string;
  visitedAt?: string;
  heroImageUrl?: string;
};

export type LatestVisitedStamp = {
  stampId: string;
  stampNumber?: string;
  stampName: string;
  visitedAt?: string;
};

export type FriendsOverviewData = {
  currentUserId: string;
  friendCount: number;
  incomingRequestCount: number;
  outgoingRequestCount: number;
  friends: {
    id: string;
    name: string;
    picture?: string;
    progressUnavailable?: boolean;
    friendshipId: string;
    isAllowedToStampForMe: boolean;
    isAllowedToStampForFriend: boolean;
    visitedCount: number;
    completionPercent: number;
  }[];
  incomingRequests: {
    id: string;
    pendingRequestId: string;
    userId: string;
    name: string;
    picture?: string;
  }[];
  outgoingRequests: {
    id: string;
    friendshipId: string;
    userId: string;
    name: string;
    picture?: string;
  }[];
};

export type SearchUserResult = {
  /** Set when only the progress failed to load; the counts are then placeholders. */
  progressUnavailable?: boolean;
  id: string;
  name: string;
  picture?: string;
  isFriend: boolean;
  visitedCount: number;
  completionPercent: number;
  /** False when the backend keeps this user's progress private (not a mutual friend). */
  progressVisible?: boolean;
};

export type CurrentUserProfileData = {
  id: string;
  name: string;
  picture?: string;
  onboardingCompleted?: boolean;
  roles?: string[];
};

export type FriendshipRelationshipState =
  | 'self'
  | 'friend'
  | 'incoming_request'
  | 'outgoing_request'
  | 'not_connected';

export type UserProfileOverviewData = {
  userId: string;
  name: string;
  picture?: string;
  relationship: FriendshipRelationshipState;
  friendshipId: string | null;
  pendingRequestId: string | null;
  isAllowedToStampForMe: boolean;
  visitedCount: number;
  completionPercent: number;
  sharedVisitedCount: number;
  collectorSinceYear: number | null;
  latestVisits: ProfileVisitEntry[];
  stampings: ProfileVisitEntry[];
  friends: {
    id: string;
    name: string;
    picture?: string;
    progressUnavailable?: boolean;
    visitedCount: number;
    completionPercent: number;
  }[];
  achievements: {
    id: string;
    label: string;
    value: string;
  }[];
  stampBuckets: {
    shared: number;
    friendOnly: number;
    meOnly: number;
    neither: number;
  };
  stampComparisons: {
    stamp: Stampbox;
    meVisited: boolean;
    userVisited: boolean;
  }[];
};

/** Parts that could not be loaded and must not look empty. */
type UnavailableDetailPart = 'nearbyStamps' | 'nearbyParking' | 'friendVisits';

export type StampDetailData = {
  unavailable?: UnavailableDetailPart[];
  stamp: Stampbox;
  nearbyStamps: {
    activeNotices?: string;
    ID: string;
    number?: string;
    name: string;
    heroImageUrl?: string;
    imageCaption?: string;
    distanceKm: number | null;
    durationMinutes: number | null;
    elevationGainMeters: number | null;
    elevationLossMeters: number | null;
    isStraightLine?: boolean;
    source?: RouteSource;
  }[];
  nearbyParking: {
    ID: string;
    name: string;
    distanceKm: number | null;
    durationMinutes: number | null;
    elevationGainMeters: number | null;
    elevationLossMeters: number | null;
    isStraightLine?: boolean;
    source?: RouteSource;
  }[];
  friendVisits: {
    id: string;
    name: string;
    picture?: string;
    createdAt?: string;
  }[];
  myVisits: VisitStamping[];
  myNote: StampNote | null;
};

export type ParkingDetailData = {
  unavailable?: UnavailableDetailPart[];
  parking: ParkingSpot;
  nearbyStamps: {
    activeNotices?: string;
    ID: string;
    number?: string;
    name: string;
    heroImageUrl?: string;
    imageCaption?: string;
    distanceKm: number | null;
    durationMinutes: number | null;
    elevationGainMeters: number | null;
    elevationLossMeters: number | null;
    isStraightLine?: boolean;
    source?: RouteSource;
  }[];
  nearbyParking: {
    ID: string;
    name: string;
    distanceKm: number | null;
    durationMinutes: number | null;
    elevationGainMeters: number | null;
    elevationLossMeters: number | null;
    isStraightLine?: boolean;
    source?: RouteSource;
  }[];
};

export type MapStamp = Stampbox & {
  kind: 'visited-stamp' | 'open-stamp';
  visitedAt?: string;
};

export type MapParkingSpot = ParkingSpot & {
  kind: 'parking';
};

export type MapData = {
  stamps: MapStamp[];
  parkingSpots: MapParkingSpot[];
};

export type Tour = {
  ID: string;
  previewSvg?: string;
  /** Cacheable URL of the server-rendered map preview (WebP), if already rendered. */
  previewImageUrl?: string;
  name: string;
  distance: number | null;
  duration: number | null;
  stampCount: number | null;
  newStampCountForUser: number | null;
  idListTravelTimes: string;
  totalElevationGain: number | null;
  totalElevationLoss: number | null;
  /** The totals are lower bounds. Missing when neither the backend nor the path tells. */
  elevationIncomplete?: boolean;
  createdBy?: string;
  createdByName?: string;
  createdByPicture?: string;
  createdAt?: string;
  groupFilterStampings?: string;
  averageGroupStampings: number | null;
};

/** 'osm': calculated with OpenStreetMap data, which has to be named next to the route. */
export type RouteSource = 'osm';

export type TourPathEntry = {
  travelTime_ID: string;
  tour_ID: string;
  rank: number;
  travelTime?: {
    ID: string;
    positionString?: string;
    name?: string;
    toPoiType?: string;
    fromPoi?: string;
    toPoi?: string;
    durationSeconds: number | null;
    distanceMeters: number | null;
    travelMode?: string;
    elevationGain: number | null;
    elevationLoss: number | null;
    source?: RouteSource;
  };
};

export type RouteToStampFromPositionData = {
  distanceMeters: number;
  durationSeconds: number | null;
  elevationGainMeters: number | null;
  elevationLossMeters: number | null;
  // False for a calculated walking route. Missing in responses of older backends, which do not tell
  // routes and straight lines apart.
  isStraightLine?: boolean;
  source?: RouteSource;
};

export type TourDetailResponse = {
  stampCount: number | null;
  newStampCountForUser: number | null;
  distance: number | null;
  duration: number | null;
  id: string;
  groupSize: number | null;
  averageGroupStampings: number | null;
  path: TourPathEntry[];
};

export type TourUpdateResponse = {
  ID: string;
  distance: number | null;
  duration: number | null;
  stampCount: number | null;
  newStampCountForUser: number | null;
  idListTravelTimes: string;
  totalElevationGain: number | null;
  totalElevationLoss: number | null;
  /** The totals are lower bounds. Missing when neither the backend nor the path tells. */
  elevationIncomplete?: boolean;
  path: TourPathEntry[];
};

export type HikingRouteDrive = { durationSeconds: number; distanceMeters: number };

export type HikingRouteResult = TourDetailResponse & {
  /** Drives from the start to the round and back, which its duration leaves out. */
  driveThere?: HikingRouteDrive;
  driveBack?: HikingRouteDrive;
  /** Title chosen before sign-in, independent of the new account’s POI cache. */
  suggestedName?: string;
  previewSvg?: string;
  idListTravelTimes: string;
  matchingStampCount: number;
  totalElevationGain: number | null;
  totalElevationLoss: number | null;
  /** The totals are lower bounds. Missing when neither the backend nor the path tells. */
  elevationIncomplete?: boolean;
};

export type HikingRouteParameters = {
  maxDepth: number;
  maxDuration: number;
  maxDistance: number;
  minStampCount: number;
  allowDriveInRoute: boolean;
  latitudeStart: string;
  longitudeStart: string;
  groupFilterStampings?: string;
  groupMode: 'missing_all' | 'missing_any';
  // Promises a round: the server relaxes the search step by step until it finds one.
  ensureResult?: boolean;
};

export type HikingRouteRelaxationReason =
  | 'moreParking'
  | 'fewerStamps'
  | 'longerDuration'
  | 'fartherStart'
  | 'alreadyStamped';

export type HikingRouteRelaxation = {
  stage: number;
  reasons: HikingRouteRelaxationReason[];
  // Values the relaxed search actually used.
  maxDuration: number;
  minStampCount: number;
  // Straight-line meters from the start to the first proposal's start spot.
  startDistanceMeters: number | null;
};

export type HikingRouteCalculationResponse = {
  results: HikingRouteResult[];
  searchLimited: boolean;
  // Straight-line meters from the start to the nearest parking spot.
  startParkingDistance: number | null;
  // Null when the unrelaxed search already found rounds.
  relaxation?: HikingRouteRelaxation | null;
};

export type PointOfInterest = {
  ID: string;
  name: string;
  poiType: string;
  stampNumber?: string;
  orderBy?: string;
  latitude?: number;
  longitude?: number;
  heroImageUrl?: string;
  imageCaption?: string;
  description?: string;
};

export type RouteMetrics = {
  distanceKm: number | null;
  durationMinutes: number | null;
  elevationGainMeters: number | null;
  elevationLossMeters: number | null;
  // No walking route known: distanceKm is the straight line, so no walking time is derived from it.
  isStraightLine?: boolean;
  source?: RouteSource;
};

export type PlaceSearchResult = {
  placeId: string;
  name: string;
  formattedAddress: string;
  latitude: number;
  longitude: number;
  provider: 'google';
};

function buildStringEqualsFilter(field: string, value: string) {
  return `${field} eq '${escapeODataString(value)}'`;
}

function buildStringNotEqualsFilter(field: string, value: string) {
  return `${field} ne '${escapeODataString(value)}'`;
}

function normalizeBaseUrl(url: string) {
  return url.replace(/\/$/, '');
}

function buildLegacyQuery(query: LegacyQueryEntry[]) {
  const parts = query
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);

  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

function buildQuery(query?: QueryInput) {
  if (!query) {
    return '';
  }

  if (Array.isArray(query)) {
    return buildLegacyQuery(query);
  }

  return buildODataQuery(query);
}

function buildUrl(path: string, query?: QueryInput, serviceSegment: ODataServiceSegment = 'api') {
  return `${normalizeBaseUrl(appConfig.backendUrl)}/odata/v4/${serviceSegment}/${path}${buildQuery(query)}`;
}

function buildV2Url(path: string) {
  return `${normalizeBaseUrl(appConfig.backendUrl)}/odata/v2/api/${path}`;
}

function buildStringKeyPath(entitySet: string, id: string) {
  return `${entitySet}('${escapeODataString(id)}')`;
}

function escapeODataString(value: string) {
  return value.replace(/'/g, "''");
}

export class HttpStatusError extends Error {
  status: number;
  body: string;

  constructor(status: number, message: string, body = '') {
    let readableMessage = message;
    if (status >= 500) {
      readableMessage = 'Der Dienst ist gerade nicht erreichbar. Bitte versuche es später erneut.';
    } else if (status === 403) {
      readableMessage = 'Für diese Aktion fehlt dir die Berechtigung.';
    } else {
      try {
        const payload = JSON.parse(message);
        const detail = payload?.error?.message;
        if (typeof detail === 'string' && detail.trim()) readableMessage = detail;
        else if (typeof detail?.value === 'string') readableMessage = detail.value;
      } catch {
        // Plain-text validation messages remain useful to the person editing.
      }
    }
    super(readableMessage);
    this.name = 'HttpStatusError';
    this.status = status;
    this.body = body;
  }
}

function parsePotentialJson(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return value;
  }

  if (
    !(trimmed.startsWith('{') && trimmed.endsWith('}')) &&
    !(trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    return value;
  }

  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return value;
  }
}

function unwrapODataEnvelope(payload: unknown, functionName?: string): unknown {
  if (payload === null || payload === undefined) {
    return payload;
  }

  if (typeof payload === 'string') {
    const parsed = parsePotentialJson(payload);
    if (parsed === payload) {
      return payload;
    }

    return unwrapODataEnvelope(parsed, functionName);
  }

  if (typeof payload !== 'object') {
    return payload;
  }

  const record = payload as Record<string, unknown>;

  if (functionName && functionName in record) {
    return unwrapODataEnvelope(record[functionName], functionName);
  }

  if ('oData' in record) {
    return unwrapODataEnvelope(record.oData, functionName);
  }

  if ('d' in record) {
    return unwrapODataEnvelope(record.d, functionName);
  }

  const keys = Object.keys(record);
  if (keys.length === 1 && keys[0] === 'value') {
    return unwrapODataEnvelope(record.value, functionName);
  }

  return payload;
}

function parseODataFunctionResult<T>(payload: unknown, functionName: string): T {
  const unwrapped = unwrapODataEnvelope(payload, functionName);

  if (typeof unwrapped === 'string') {
    const parsed = parsePotentialJson(unwrapped);
    return (parsed as T) ?? (unwrapped as T);
  }

  return unwrapped as T;
}

function unwrapNumericODataResult(payload: unknown) {
  const direct = toRoundedNumberOrNull(payload);
  if (direct !== null) {
    return direct;
  }

  if (payload && typeof payload === 'object' && 'value' in payload) {
    return toRoundedNumberOrNull((payload as { value?: unknown }).value);
  }

  return null;
}

function normalizeBoolean(value: unknown) {
  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') {
      return true;
    }
    if (normalized === 'false') {
      return false;
    }
  }

  return undefined;
}

async function readErrorBody(response: Response) {
  try {
    return (await response.text()).trim();
  } catch {
    return '';
  }
}

const COMPACT_ODATA_ACCEPT = 'application/json;odata.metadata=none';
const COMPACT_ODATA_PREFER = 'omit-values=nulls';

/**
 * Callers sign out on an `UnauthorizedError`. An expired token only means that the session still has to be
 * renewed, which can take a while on a weak signal, so it must not end the session.
 */
function unauthorizedError(accessToken: string) {
  let expired = false;
  if (appConfig.authMode !== 'basic') {
    try { expired = (jwtDecode(accessToken).exp ?? Infinity) * 1000 <= Date.now(); } catch { /* Not a JWT. */ }
  }
  return expired
    ? Object.assign(new Error('Deine Anmeldung wird gerade erneuert. Bitte versuche es gleich noch einmal.'), { name: 'ExpiredTokenError' })
    : Object.assign(new Error('Unauthorized'), { name: 'UnauthorizedError' });
}

async function fetchOData<T>(accessToken: string, url: string, signal?: AbortSignal) {
  assertLiveBackend();
  const authScope = getAuthScopeKey(accessToken);
  const scopeGeneration = getODataEtagScopeGeneration(authScope);
  const requestInvalidationSeq = getODataEtagInvalidationSeq();
  const cached = odataEtagCache.get(authScope, url);
  const headers: Record<string, string> = {
    Accept: COMPACT_ODATA_ACCEPT,
    Prefer: COMPACT_ODATA_PREFER,
    Authorization: `${appConfig.authMode === 'basic' ? 'Basic' : 'Bearer'} ${accessToken}`,
  };
  if (cached) {
    headers['If-None-Match'] = cached.etag;
  }

  const response = await fetch(url, { headers, ...(signal ? { signal } : {}) });

  if (response.status === 401) {
    invalidateUnauthorizedAuthToken(accessToken, authScope, scopeGeneration, requestInvalidationSeq);
    throw unauthorizedError(accessToken);
  }

  if (response.status === 304) {
    if (!cached || !isODataEtagScopeGenerationCurrent(authScope, scopeGeneration)) {
      throw new Error('Cached OData response invalidated while conditional request was in flight');
    }
    return JSON.parse(cached.bodyText) as T;
  }

  if (!response.ok) {
    const errorBody = await readErrorBody(response);
    throw new HttpStatusError(
      response.status,
      errorBody || `Request failed with status ${response.status}`,
      errorBody
    );
  }

  const data = (await response.json()) as T;
  if (isODataEtagScopeGenerationCurrent(authScope, scopeGeneration)) {
    const etag = typeof response.headers?.get === 'function' ? response.headers.get('etag') : null;
    const cacheControl =
      typeof response.headers?.get === 'function' ? response.headers.get('cache-control') : null;
    if (response.status === 200 && etag && (!cacheControl || !/\bno-store\b/i.test(cacheControl))) {
      odataEtagCache.set(authScope, url, etag, JSON.stringify(data));
    } else {
      odataEtagCache.delete(authScope, url);
    }
  }

  return data;
}

export type ServerInfo = {
  version: string;
  serverTime: string;
};

export function fetchServerInfo(accessToken: string) {
  return fetchOData<ServerInfo>(accessToken, buildUrl('getServerInfo()'));
}

async function fetchPublicOData<T>(url: string, signal?: AbortSignal) {
  assertLiveBackend();
  const scopeGeneration = getODataEtagScopeGeneration(PUBLIC_ETAG_SCOPE);
  const cached = odataEtagCache.get(PUBLIC_ETAG_SCOPE, url);
  const headers: Record<string, string> = {
    Accept: COMPACT_ODATA_ACCEPT,
    Prefer: COMPACT_ODATA_PREFER,
  };
  if (cached) {
    headers['If-None-Match'] = cached.etag;
  }

  const response = await fetch(url, {
    signal,
    headers,
  });

  if (response.status === 304) {
    if (!cached || !isODataEtagScopeGenerationCurrent(PUBLIC_ETAG_SCOPE, scopeGeneration)) {
      throw new Error('Cached OData response invalidated while conditional request was in flight');
    }
    return JSON.parse(cached.bodyText) as T;
  }

  if (!response.ok) {
    const errorBody = await readErrorBody(response);
    throw new HttpStatusError(
      response.status,
      errorBody || `Request failed with status ${response.status}`,
      errorBody
    );
  }

  const data = (await response.json()) as T;
  if (isODataEtagScopeGenerationCurrent(PUBLIC_ETAG_SCOPE, scopeGeneration)) {
    const etag = typeof response.headers?.get === 'function' ? response.headers.get('etag') : null;
    const cacheControl =
      typeof response.headers?.get === 'function' ? response.headers.get('cache-control') : null;
    if (response.status === 200 && etag && (!cacheControl || !/\bno-store\b/i.test(cacheControl))) {
      odataEtagCache.set(PUBLIC_ETAG_SCOPE, url, etag, JSON.stringify(data));
    } else {
      odataEtagCache.delete(PUBLIC_ETAG_SCOPE, url);
    }
  }

  return data;
}

export async function fetchAppAnnouncement() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const url = buildUrl('AppAnnouncements', { filter: { slot: 'active' }, top: 1 }, 'public');
    const { value } = await fetchPublicOData<ODataCollection<AppAnnouncement>>(url, controller.signal);
    return value?.[0] ?? null;
  } finally {
    clearTimeout(timeout);
  }
}

export function publishAppAnnouncement(accessToken: string, input: AppAnnouncementInput) {
  return mutateOData<{ value: string }>(accessToken, buildUrl('publishAppAnnouncement'), {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function withdrawAppAnnouncement(accessToken: string, revision: string) {
  return mutateOData<null>(accessToken, buildUrl('withdrawAppAnnouncement'), {
    method: 'POST',
    body: JSON.stringify({ revision }),
  });
}

export async function fetchAppUpdatePrompts() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const url = buildUrl('AppUpdatePrompts', { top: 50 }, 'public');
    const { value } = await fetchPublicOData<ODataCollection<AppUpdatePrompt>>(url, controller.signal);
    return value ?? [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchAdminAppUpdatePrompts(accessToken: string) {
  const url = buildUrl('AppUpdatePrompts', { orderBy: 'modifiedAt desc' });
  const { value } = await fetchOData<ODataCollection<AppUpdatePrompt & { active: boolean }>>(accessToken, url);
  return value ?? [];
}

export function saveAppUpdatePrompt(accessToken: string, input: AppUpdatePromptInput & { ID?: string }) {
  return mutateOData<{ value: string }>(accessToken, buildUrl('saveAppUpdatePrompt'), {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function deleteAppUpdatePrompt(accessToken: string, id: string) {
  return mutateOData<null>(accessToken, buildUrl('deleteAppUpdatePrompt'), {
    method: 'POST',
    body: JSON.stringify({ ID: id }),
  });
}

async function mutateOData<T>(
  accessToken: string,
  url: string,
  init: RequestInit & { body?: string }
) {
  assertLiveBackend();
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      Authorization: `${appConfig.authMode === 'basic' ? 'Basic' : 'Bearer'} ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });

  if (response.status === 401) {
    throw unauthorizedError(accessToken);
  }

  if (!response.ok) {
    const errorBody = await readErrorBody(response);
    throw new HttpStatusError(
      response.status,
      errorBody || `Request failed with status ${response.status}`,
      errorBody
    );
  }

  if (response.status === 204) {
    return null as T;
  }

  return (await response.json()) as T;
}

function parseActionStringResult(payload: unknown) {
  if (typeof payload === 'string') {
    return payload;
  }

  if (
    payload &&
    typeof payload === 'object' &&
    'value' in payload &&
    typeof (payload as { value?: unknown }).value === 'string'
  ) {
    return (payload as { value: string }).value;
  }

  return '';
}

// Android has no request limit of its own, so a read lost in a dead zone would block the offline
// sync for minutes. Generous enough for the whole catalog on a slow connection.
const COLLECTION_TIMEOUT_MS = 45_000;
/** A single small record that the start of the app can depend on. */
const PROFILE_TIMEOUT_MS = 15_000;

async function withReadTimeout<T>(timeoutMs: number, read: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await read(controller.signal);
  } catch (error) {
    if (controller.signal.aborted) {
      throw Object.assign(new Error('Die Verbindung ist zu langsam. Bitte versuche es später erneut.'), { name: 'TimeoutError' });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchCollection<T>(
  accessToken: string,
  entitySet: string,
  query?: QueryInput
) {
  const payload = await withReadTimeout(COLLECTION_TIMEOUT_MS, (signal) =>
    fetchOData<ODataCollection<T>>(accessToken, buildUrl(entitySet, query), signal));
  return payload.value ?? [];
}

/** An older backend rejects requests it does not know; every other failure is a real one. */
function isUnsupportedByServer(error: unknown) {
  return error instanceof HttpStatusError && [400, 404, 501].includes(error.status);
}

/** Null when a secondary part of a page failed; the page then says so. An invalid session still ends the request. */
async function optionalPart<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof Error && error.name === 'UnauthorizedError') throw error;
    return null;
  }
}

async function fetchPublicCollection<T>(
  entitySet: string,
  query?: QueryInput
) {
  const payload = await withReadTimeout(COLLECTION_TIMEOUT_MS, (signal) =>
    fetchPublicOData<ODataCollection<T>>(buildUrl(entitySet, query, 'public'), signal));
  return payload.value ?? [];
}

async function fetchPublicEntityById<T>(
  entitySet: string,
  id: string,
  query?: LegacyQueryEntry[]
) {
  const rows = await fetchPublicCollection<T>(entitySet, [
    ...(query ?? []),
    ['$filter', `ID eq ${id}`],
    ['$top', 1],
  ]);

  if (rows.length > 0) {
    return rows[0];
  }

  throw new Error(`${entitySet} ${id} not found`);
}

async function fetchEntityById<T>(
  accessToken: string,
  entitySet: string,
  id: string,
  query?: LegacyQueryEntry[]
) {
  const rows = await fetchCollection<T>(accessToken, entitySet, [
    ...(query ?? []),
    ['$filter', `ID eq ${id}`],
    ['$top', 1],
  ]);

  if (rows.length > 0) {
    return rows[0];
  }

  throw new Error(`${entitySet} ${id} not found`);
}

async function fetchStringEntityById<T>(
  accessToken: string,
  entitySet: string,
  field: string,
  value: string,
  query?: LegacyQueryEntry[]
) {
  const rows = await fetchCollection<T>(accessToken, entitySet, [
    ...(query ?? []),
    ['$filter', `${field} eq '${escapeODataString(value)}'`],
    ['$top', 1],
  ]);

  if (rows.length > 0) {
    return rows[0];
  }

  throw new Error(`${entitySet} ${value} not found`);
}

async function fetchCurrentUserRecord(accessToken: string) {
  const payload = await withReadTimeout(PROFILE_TIMEOUT_MS, (signal) => fetchOData<unknown>(
    accessToken,
    buildUrl('getCurrentUser()', {
      select: ['ID', 'name', 'picture', 'isFriend', 'onboardingCompleted', 'roles'],
    }),
    signal
  ));

  const unwrapped = unwrapODataEnvelope(payload, 'getCurrentUser');
  const rootRecord =
    unwrapped && typeof unwrapped === 'object'
      ? (unwrapped as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  const nestedRecord =
    rootRecord.d && typeof rootRecord.d === 'object'
      ? (rootRecord.d as Record<string, unknown>)
      : rootRecord;

  const id = safeTrim(nestedRecord.ID) || safeTrim(nestedRecord.id) || safeTrim(nestedRecord.sub);
  if (!id) {
    throw new Error('Current user record missing ID');
  }

  const rawRoles = nestedRecord.roles ?? nestedRecord._roles;

  return {
    ID: id,
    name: safeTrim(nestedRecord.name) || safeTrim(nestedRecord.nickname) || undefined,
    picture: safeTrim(nestedRecord.picture) || undefined,
    isFriend: typeof nestedRecord.isFriend === 'boolean' ? nestedRecord.isFriend : undefined,
    onboardingCompleted: normalizeBoolean(nestedRecord.onboardingCompleted),
    roles:
      Array.isArray(rawRoles) || typeof rawRoles === 'string'
        ? (rawRoles as string | string[])
        : undefined,
  } satisfies User;
}

function normalizeIdList(ids: string[]) {
  return [...new Set(ids.map((id) => safeTrim(id)).filter(Boolean))];
}

function buildGroupStampingsFilter(groupUserIds?: string[]) {
  const groupFilter = normalizeIdList(groupUserIds ?? []).join(',');
  return groupFilter
    ? buildStringNotEqualsFilter('groupFilterStampings', groupFilter)
    : undefined;
}

function combineODataFilters(...filters: (string | undefined)[]) {
  const activeFilters = filters.filter((filter): filter is string => Boolean(filter));
  if (activeFilters.length === 0) {
    return undefined;
  }

  // Keep the synthetic groupFilterStampings comparison at the top expression
  // level. The CAP read handler scans that level to extract the CSV payload.
  return activeFilters.join(' and ');
}

function toFiniteNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function toRoundedNumberOrNull(value: unknown) {
  const parsed = toFiniteNumber(value);
  return parsed === null ? null : Math.round(parsed);
}

const routeSource = (value: unknown): { source?: RouteSource } => (value === 'osm' ? { source: value } : {});

function normalizeTravelTime(value?: TravelTimeRow) {
  if (!value?.ID) {
    return undefined;
  }

  return {
    ID: value.ID,
    positionString: safeTrim(value.positionString) || undefined,
    name: safeTrim(value.name) || undefined,
    toPoiType: safeTrim(value.toPoiType) || undefined,
    fromPoi: safeTrim(value.fromPoi) || undefined,
    toPoi: safeTrim(value.toPoi) || undefined,
    durationSeconds: toRoundedNumberOrNull(value.durationSeconds),
    distanceMeters: toRoundedNumberOrNull(value.distanceMeters),
    travelMode: safeTrim(value.travelMode) || undefined,
    elevationGain: toFiniteNumber(value.elevationGain),
    elevationLoss: toFiniteNumber(value.elevationLoss),
    ...routeSource(value.source),
  } satisfies TourPathEntry['travelTime'];
}

function normalizeTourPathEntry(value: TourPathRow) {
  return {
    travelTime_ID: safeTrim(value.travelTime_ID),
    tour_ID: safeTrim(value.tour_ID),
    rank: toRoundedNumberOrNull(value.rank) ?? 0,
    travelTime: normalizeTravelTime(value.travelTime ? {
      ...value.travelTime,
      ID: value.travelTime.ID || safeTrim(value.travelTime_ID),
    } : undefined),
  } satisfies TourPathEntry;
}

function aggregateTourMetricsFromPath(path: TourPathEntry[]) {
  let totalDistanceMeters = 0;
  let totalDurationSeconds = 0;
  let hasDistanceData = false;
  let hasDurationData = false;

  for (const entry of path) {
    const travelTime = entry.travelTime;
    if (!travelTime) {
      continue;
    }

    if (typeof travelTime.distanceMeters === 'number' && Number.isFinite(travelTime.distanceMeters)) {
      hasDistanceData = true;
      if (!isDriveTravelMode(travelTime.travelMode)) {
        totalDistanceMeters += travelTime.distanceMeters;
      }
    }

    if (typeof travelTime.durationSeconds === 'number' && Number.isFinite(travelTime.durationSeconds)) {
      hasDurationData = true;
      totalDurationSeconds += travelTime.durationSeconds;
    }
  }

  return {
    distance: hasDistanceData ? Math.max(0, Math.round(totalDistanceMeters)) : null,
    duration: hasDurationData ? Math.max(0, Math.round(totalDurationSeconds)) : null,
  };
}

function normalizeTourElevation(
  value: { totalElevationGain?: unknown; totalElevationLoss?: unknown },
  path: TourPathEntry[]
) {
  const totals = {
    totalElevationGain: toFiniteNumber(value.totalElevationGain),
    totalElevationLoss: toFiniteNumber(value.totalElevationLoss),
  };
  return { ...totals, elevationIncomplete: isTourElevationIncomplete(totals, path) };
}

function buildTourPreviewImageUrl(tourId: string, version: unknown) {
  const safeVersion = safeTrim(version);
  if (!/^[0-9a-f]{16}$/.test(safeVersion) || !/^[0-9a-f-]{36}$/i.test(tourId)) return undefined;
  return `${normalizeBaseUrl(appConfig.backendUrl)}/tour-preview/${tourId}.webp?v=${safeVersion}`;
}

// Starts rendering the list image right after a route was saved, without delaying the
// save. It is a request of its own because the backend only gets CPU while serving one.
async function prepareTourPreviewImage(tourId: string) {
  try {
    await fetch(`${normalizeBaseUrl(appConfig.backendUrl)}/tour-preview/${tourId}.webp`, {
      mode: 'no-cors',
      // The URL stays the same across route changes, so a cached image must not answer it.
      cache: 'no-store',
    });
  } catch {
    // Only a head start: the tour list requests a missing image again.
  }
}

function normalizeTourRow(value: TourRow) {
  return {
    ID: value.ID,
    name: safeTrim(value.name) || 'Unbenannte Tour',
    previewSvg: safeTrim(value.previewSvg) || undefined,
    previewImageUrl: buildTourPreviewImageUrl(value.ID, value.previewImageVersion),
    distance: toFiniteNumber(value.distance),
    duration: toFiniteNumber(value.duration),
    stampCount: toRoundedNumberOrNull(value.stampCount),
    newStampCountForUser: toRoundedNumberOrNull(value.newStampCountForUser),
    idListTravelTimes: safeTrim(value.idListTravelTimes),
    totalElevationGain: toFiniteNumber(value.totalElevationGain),
    totalElevationLoss: toFiniteNumber(value.totalElevationLoss),
    elevationIncomplete: value.elevationIncomplete ?? undefined,
    createdBy: safeTrim(value.createdBy) || undefined,
    createdByName: safeTrim(value.creator?.name) || undefined,
    createdByPicture: safeTrim(value.creator?.picture) || undefined,
    createdAt: safeTrim(value.createdAt) || undefined,
    groupFilterStampings: safeTrim(value.groupFilterStampings) || undefined,
    averageGroupStampings: toFiniteNumber(value.AverageGroupStampings),
  } satisfies Tour;
}

function normalizePointOfInterestRow(value: PointOfInterestRow) {
  return {
    ID: value.ID,
    name: safeTrim(value.name) || value.ID,
    poiType: safeTrim(value.poiType) || 'unknown',
    stampNumber: safeTrim(value.stampNumber) || undefined,
    orderBy: safeTrim(value.orderBy) || undefined,
    latitude: toFiniteNumber(value.latitude) ?? undefined,
    longitude: toFiniteNumber(value.longitude) ?? undefined,
    heroImageUrl: safeTrim(value.heroImageUrl) || undefined,
    imageCaption: safeTrim(value.imageCaption) || undefined,
    description: safeTrim(value.description) || undefined,
  } satisfies PointOfInterest;
}

function compareODataOrderByAsc(left?: string, right?: string) {
  const leftHasValue = left !== undefined;
  const rightHasValue = right !== undefined;
  if (!leftHasValue && !rightHasValue) {
    return 0;
  }
  if (!leftHasValue) {
    return -1;
  }
  if (!rightHasValue) {
    return 1;
  }
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

const INACTIVE_POI_CLOCK_OVERLAP_MS = 24 * 60 * 60 * 1000;

export async function fetchInactiveStampPointsOfInterest(accessToken: string) {
  const nowMs = Date.now();
  const futureWindowIso = new Date(nowMs - INACTIVE_POI_CLOCK_OVERLAP_MS).toISOString();
  const expiredWindowIso = new Date(nowMs + INACTIVE_POI_CLOCK_OVERLAP_MS).toISOString();
  return fetchCollection<Stampbox>(accessToken, 'Stampboxes', {
    select: [
      'ID',
      'name',
      'number',
      'orderBy',
      'latitude',
      'longitude',
      'heroImageUrl',
      'imageCaption',
      'description',
    ],
    filter: `((validFrom ne null and validFrom gt ${futureWindowIso}) or (validTo ne null and validTo lt ${expiredWindowIso})) and latitude ne null and longitude ne null`,
    orderBy: 'orderBy asc',
    top: 1000,
  });
}

export function buildPointsOfInterestFromCatalog(
  stamps: Stampbox[],
  parkingSpots: ParkingSpot[],
  additionalStamps: Stampbox[] = []
): PointOfInterest[] {
  const entries: { poi: PointOfInterest; rawOrderBy?: string; index: number }[] = [];
  const seenStampIds = new Set<string>();
  let index = 0;

  for (const stamp of [...stamps, ...additionalStamps]) {
    if (seenStampIds.has(stamp.ID)) {
      continue;
    }
    seenStampIds.add(stamp.ID);

    const latitude = toFiniteNumber(stamp.latitude);
    const longitude = toFiniteNumber(stamp.longitude);
    if (latitude === null || longitude === null) {
      continue;
    }

    entries.push({
      poi: normalizePointOfInterestRow({
        ID: stamp.ID,
        name: stamp.name,
        poiType: 'stamp',
        stampNumber: stamp.number,
        orderBy: stamp.orderBy,
        latitude,
        longitude,
        heroImageUrl: stamp.heroImageUrl,
        imageCaption: stamp.imageCaption,
        description: stamp.description,
      }),
      rawOrderBy: typeof stamp.orderBy === 'string' ? stamp.orderBy : undefined,
      index: index++,
    });
  }

  for (const parkingSpot of parkingSpots) {
    const latitude = toFiniteNumber(parkingSpot.latitude);
    const longitude = toFiniteNumber(parkingSpot.longitude);
    if (latitude === null || longitude === null) {
      continue;
    }

    entries.push({
      poi: normalizePointOfInterestRow({
        ID: parkingSpot.ID,
        name: parkingSpot.name,
        poiType: 'parking',
        stampNumber: '',
        orderBy: '999',
        latitude,
        longitude,
        heroImageUrl: '',
        imageCaption: '',
        description: parkingSpot.description,
      }),
      rawOrderBy: '999',
      index: index++,
    });
  }

  return entries
    .sort((left, right) => {
      const orderDiff = compareODataOrderByAsc(left.rawOrderBy, right.rawOrderBy);
      if (orderDiff !== 0) {
        return orderDiff;
      }

      const idDiff = compareODataOrderByAsc(left.poi.ID, right.poi.ID);
      return idDiff !== 0 ? idDiff : left.index - right.index;
    })
    .map((entry) => entry.poi);
}

function normalizePlaceSearchResultRow(value: unknown): PlaceSearchResult | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const row = value as Record<string, unknown>;
  const placeId = safeTrim(row.placeId);
  const name = safeTrim(row.name);
  const formattedAddress = safeTrim(row.formattedAddress);
  const latitude = toFiniteNumber(row.latitude);
  const longitude = toFiniteNumber(row.longitude);

  if (!placeId || !name || latitude === null || longitude === null) {
    return null;
  }

  return {
    placeId,
    name,
    formattedAddress,
    latitude,
    longitude,
    provider: 'google',
  } satisfies PlaceSearchResult;
}

function normalizeOptionalTotalCount(totalCount?: number | null) {
  return typeof totalCount === 'number' && Number.isFinite(totalCount) && totalCount > 0 ? totalCount : null;
}

async function fetchTotalStampCount(accessToken: string) {
  const rows = await fetchCollection<Stampbox>(accessToken, 'Stampboxes', {
    select: ['ID', 'number', 'stampType', 'catalogKey'],
    top: 1000,
  });
  return regularStampCounts(rows).total;
}

function parseActionArrayResult<T>(payload: unknown) {
  if (Array.isArray(payload)) {
    return payload as T[];
  }

  if (
    payload &&
    typeof payload === 'object' &&
    'value' in payload &&
    Array.isArray((payload as { value?: unknown }).value)
  ) {
    return (payload as { value: T[] }).value;
  }

  const rawValue = parseActionStringResult(payload);
  if (!rawValue) {
    return [] as T[];
  }

  const parsed: unknown = JSON.parse(rawValue);
  if (!Array.isArray(parsed)) throw new Error('Unexpected action response');
  return parsed as T[];
}

async function fetchUsersProgressFromAction(
  accessToken: string,
  userIds: string[],
  totalCount?: number | null
) {
  const uniqueUserIds = normalizeIdList(userIds);
  if (uniqueUserIds.length === 0) {
    return new Map<string, { visitedCount: number; completionPercent: number }>();
  }

  const actionResponse = await mutateOData<unknown>(accessToken, buildUrl('getUsersProgress'), {
    method: 'POST',
    body: JSON.stringify({
      sGroupUserIds: uniqueUserIds.join(','),
    }),
  });
  const rows = parseActionArrayResult<UserProgressRow>(actionResponse);
  const progressByUserId = new Map<string, { visitedCount: number; completionPercent: number }>();
  const normalizedTotalCount = normalizeOptionalTotalCount(totalCount);

  for (const row of rows) {
    const userId = safeTrim(row.userId || row.id || row.ID);
    if (!userId) {
      continue;
    }

    const visitedCountRaw =
      toFiniteNumber(row.visitedCount) ??
      toFiniteNumber(row.stampCount) ??
      toFiniteNumber(row.totalGroupStampings) ??
      0;
    const visitedCount = Math.max(0, Math.round(visitedCountRaw));
    const explicitCompletion = toFiniteNumber(row.completionPercent);

    progressByUserId.set(userId, {
      visitedCount,
      completionPercent:
        explicitCompletion !== null
          ? Math.max(0, Math.min(100, Math.round(explicitCompletion)))
          : normalizedTotalCount !== null
            ? computeCompletionPercent(visitedCount, normalizedTotalCount)
            : 0,
    });
  }

  return progressByUserId;
}

async function fetchSingleUserProgress(accessToken: string, userId: string, totalCount: number) {
  const stampboxes = await fetchComparisonStampboxes(accessToken, [userId]);
  const visitedCount = regularStampCounts(stampboxes.filter(stamp => Number(stamp.totalGroupStampings || 0) > 0)).total;

  return {
    visitedCount,
    completionPercent: computeCompletionPercent(visitedCount, totalCount),
  };
}

async function fetchUsersProgress(
  accessToken: string,
  userIds: string[],
  totalCount?: number | null
) {
  const uniqueUserIds = normalizeIdList(userIds);
  if (uniqueUserIds.length === 0) {
    return new Map<string, { visitedCount: number; completionPercent: number }>();
  }

  const progressByUserId = new Map<string, { visitedCount: number; completionPercent: number }>();
  let effectiveTotalCount = normalizeOptionalTotalCount(totalCount);

  let actionSucceeded = false;
  try {
    const actionProgress = await fetchUsersProgressFromAction(accessToken, uniqueUserIds, effectiveTotalCount);
    for (const [userId, progress] of actionProgress.entries()) {
      progressByUserId.set(userId, progress);
    }
    actionSucceeded = true;
  } catch (error) {
    // Only an older backend without the action is read per user; an outage must not multiply requests.
    if (!isUnsupportedByServer(error)) throw error;
  }

  // The backend omits users whose progress is private (no mutual friendship), so only
  // fall back to per-user reads when the action itself failed.
  const unresolvedUserIds = actionSucceeded
    ? []
    : uniqueUserIds.filter((userId) => !progressByUserId.has(userId));
  if (unresolvedUserIds.length > 0) {
    if (effectiveTotalCount === null) {
      effectiveTotalCount = await fetchTotalStampCount(accessToken);
    }

    const fallbackEntries = await Promise.all(
      unresolvedUserIds.map(async (userId) => [
        userId,
        await fetchSingleUserProgress(accessToken, userId, effectiveTotalCount || 0),
      ] as const)
    );

    for (const [userId, progress] of fallbackEntries) {
      progressByUserId.set(userId, progress);
    }
  }

  return progressByUserId;
}

async function buildFriendProgress(
  accessToken: string,
  friends: {
    ID: string;
    name?: string;
    picture?: string;
  }[],
  totalCount?: number,
  requireProgress = false
) {
  const request = fetchUsersProgress(
    accessToken,
    friends.map((friend) => friend.ID),
    totalCount
  );
  const progressByUserId = requireProgress ? await request : await optionalPart(request);
  const friendProgress = friends.map((friend) => ({
    id: friend.ID,
    name: friend.name || 'Freund',
    picture: friend.picture,
    ...(progressByUserId?.get(friend.ID) ?? { visitedCount: 0, completionPercent: 0 }),
    ...(progressByUserId ? {} : { progressUnavailable: true }),
  }));

  return friendProgress.sort(
    (left, right) => right.visitedCount - left.visitedCount || left.name.localeCompare(right.name)
  );
}

async function attachUserProgress<T extends { id: string }>(
  accessToken: string,
  users: T[]
) {
  if (users.length === 0) {
    return [] as (T & { visitedCount: number; completionPercent: number; progressVisible: boolean })[];
  }

  const progressByUserId = await optionalPart(fetchUsersProgress(
    accessToken,
    users.map((user) => user.id)
  ));

  return users.map((user) => ({
    ...user,
    ...(progressByUserId?.get(user.id) ?? { visitedCount: 0, completionPercent: 0 }),
    progressVisible: progressByUserId?.has(user.id) ?? false,
    ...(progressByUserId ? {} : { progressUnavailable: true }),
  }));
}

async function fetchUserFriends(accessToken: string, userId: string) {
  const rows = await fetchCollection<FriendshipRecord>(accessToken, 'Friendships', {
    select: ['ID', 'toUser_ID'],
    filter: buildStringEqualsFilter('fromUser_ID', userId),
    expand: {
      toUser: {
        select: ['ID', 'name', 'picture'],
      },
    },
    top: 250,
  });

  return rows
    .map((row) => row.toUser)
    .filter((friend): friend is User => Boolean(friend?.ID));
}

type ComparisonStampVisitRow = Pick<
  Stampbox,
  'ID' | 'hasVisited' | 'myVisitCount' | 'totalGroupStampings' | 'stampedUserIds'
>;

async function fetchComparisonStampVisits(accessToken: string, groupUserIds: string[]) {
  const groupFilter = normalizeIdList(groupUserIds).join(',');
  if (!groupFilter) {
    return [] as ComparisonStampVisitRow[];
  }

  return fetchCollection<ComparisonStampVisitRow>(accessToken, 'Stampboxes', {
    select: ['ID', 'hasVisited', 'myVisitCount', 'totalGroupStampings', 'stampedUserIds'],
    skip: 0,
    top: 1000,
    filter: buildStringNotEqualsFilter('groupFilterStampings', groupFilter),
  });
}

function mergeComparisonStampVisits(
  prefetchedStamps: Stampbox[],
  visitRows: ComparisonStampVisitRow[]
): Stampbox[] | null {
  const cachedById = new Map(prefetchedStamps.map((stamp) => [stamp.ID, stamp]));
  const merged: Stampbox[] = [];

  for (const visit of visitRows) {
    const cached = cachedById.get(visit.ID);
    if (!cached) {
      return null;
    }

    merged.push({
      ...cached,
      hasVisited: visit.hasVisited,
      myVisitCount: visit.myVisitCount,
      totalGroupStampings: visit.totalGroupStampings,
      stampedUserIds: visit.stampedUserIds,
      stampedUsers: undefined,
    });
  }

  return sortStampboxes(merged);
}

async function fetchComparisonStampboxes(accessToken: string, groupUserIds: string[]) {
  const groupFilter = [...new Set(groupUserIds.filter(Boolean))].join(',');
  if (!groupFilter) {
    return [] as Stampbox[];
  }

  const rows = await fetchCollection<Stampbox>(accessToken, 'Stampboxes', {
    select: [
      'ID',
      'number',
      'stampType',
      'catalogKey',
      'orderBy',
      'name',
      'description',
      'heroImageUrl',
      'image',
      'hasVisited',
      'myVisitCount',
      'totalGroupStampings',
      'stampedUserIds',
      'groupFilterStampings',
    ],
    skip: 0,
    top: 1000,
    orderBy: 'orderBy asc',
    filter: buildStringNotEqualsFilter('groupFilterStampings', groupFilter),
  });

  return sortStampboxes(rows);
}

async function fetchGuidFilteredCollection<T>(
  accessToken: string,
  entitySet: string,
  field: string,
  id: string,
  query?: ODataQuery
) {
  return fetchCollection<T>(accessToken, entitySet, { ...query, filter: `${field} eq ${id}` });
}

async function fetchLatestStampingsForStampAndUsers(
  accessToken: string,
  stampId: string,
  userIds: string[]
) {
  const uniqueUserIds = normalizeIdList(userIds);
  const latestStampings = new Map<string, Stamping>();
  if (uniqueUserIds.length === 0) {
    return latestStampings;
  }

  const createdByFilter = uniqueUserIds
    .map((userId) => `createdBy eq '${escapeODataString(userId)}'`)
    .join(' or ');
  const rows = await fetchCollection<Stamping>(accessToken, 'Stampings', {
    select: ['ID', 'visitedAt', 'createdAt', 'createdBy', 'stamp_ID'],
    filter: `stamp_ID eq ${stampId} and (${createdByFilter})`,
    orderBy: 'visitedAt desc,createdAt desc',
    top: Math.max(20, uniqueUserIds.length * 6),
  });

  for (const row of rows) {
    const createdBy = safeTrim(row.createdBy);
    if (createdBy && !latestStampings.has(createdBy)) latestStampings.set(createdBy, row);
  }

  return latestStampings;
}

/** Latest visit per friend; without `friendIds` the server answers for all friends. Throws on an unusable answer. */
async function fetchStampFriendVisits(
  accessToken: string,
  stampId: string,
  friendIds: string[] = []
) {
  const actionResponse = await mutateOData<unknown>(accessToken, buildUrl('getStampFriendVisits'), {
    method: 'POST',
    body: JSON.stringify({
      sStampId: stampId,
      sGroupUserIds: [...new Set(friendIds.filter(Boolean))].join(','),
    }),
  });
  const parsed: unknown = JSON.parse(parseActionStringResult(actionResponse));
  if (!Array.isArray(parsed)) throw new Error('Unexpected friend visits response');
  return parsed as StampFriendVisitRow[];
}

async function enrichLatestVisitsWithFriendVisitDates(
  accessToken: string,
  targetUserId: string,
  latestVisits: UserProfileOverviewData['latestVisits']
) {
  const unresolvedVisits = latestVisits.filter(
    (visit) => !safeTrim(visit.visitedAt) && safeTrim(visit.stampId)
  );
  if (unresolvedVisits.length === 0) {
    return latestVisits;
  }

  const targetUserIdTrimmed = safeTrim(targetUserId);
  const unresolvedStampIds = [...new Set(unresolvedVisits.map((visit) => safeTrim(visit.stampId)))].filter(
    Boolean
  ) as string[];
  const resolvedTimestampByStampId = new Map<string, string>();

  await Promise.all(
    unresolvedStampIds.map(async (stampId) => {
      try {
        const friendVisits = await fetchStampFriendVisits(accessToken, stampId, [targetUserIdTrimmed]);
        const matchingFriendVisit = friendVisits.find(
          (friendVisit) => safeTrim(friendVisit.friendId) === targetUserIdTrimmed
        );
        const timestamp =
          safeTrim(matchingFriendVisit?.visitedAt) ||
          safeTrim(matchingFriendVisit?.createdAt) ||
          safeTrim(matchingFriendVisit?.timestamp);

        if (timestamp) {
          resolvedTimestampByStampId.set(stampId, timestamp);
        }
      } catch {
        // Keep fallback behavior when the friend-visit endpoint is unavailable.
      }
    })
  );

  if (resolvedTimestampByStampId.size === 0) {
    return latestVisits;
  }

  return latestVisits
    .map((visit) => {
      if (safeTrim(visit.visitedAt)) {
        return visit;
      }

      const stampId = safeTrim(visit.stampId);
      if (!stampId) {
        return visit;
      }

      const resolvedTimestamp = resolvedTimestampByStampId.get(stampId);
      if (!resolvedTimestamp) {
        return visit;
      }

      return {
        ...visit,
        visitedAt: resolvedTimestamp,
      };
    })
    .sort(
      (left, right) =>
        new Date(right.visitedAt || 0).getTime() - new Date(left.visitedAt || 0).getTime()
    );
}

function estimateMinutes(distanceKm: number) {
  return Math.max(1, Math.round((distanceKm / 4) * 60));
}

function createFallbackRouteMetrics(distanceKm: number | null): RouteMetrics {
  return {
    distanceKm,
    durationMinutes: null,
    elevationGainMeters: null,
    elevationLossMeters: null,
    isStraightLine: distanceKm !== null,
  };
}

function selectPreferredRoute(routeRows: TravelTimeRow[]) {
  return (
    routeRows.find((row) => {
      const travelMode = safeNormalizedText(row.travelMode);
      return (
        travelMode.includes('walk') ||
        travelMode.includes('foot') ||
        travelMode.includes('hike') ||
        travelMode.includes('pedestrian')
      );
    }) ?? routeRows[0]
  );
}

function resolveRouteMetrics(routeRows: TravelTimeRow[], fallbackDistanceKm: number | null) {
  if (routeRows.length === 0) {
    return createFallbackRouteMetrics(fallbackDistanceKm);
  }

  const preferredRoute = selectPreferredRoute(routeRows);
  if (typeof preferredRoute.distanceMeters !== 'number' || !Number.isFinite(preferredRoute.distanceMeters)) {
    return createFallbackRouteMetrics(fallbackDistanceKm);
  }

  const distanceKm = preferredRoute.distanceMeters / 1000;
  const durationMinutes =
    typeof preferredRoute.durationSeconds === 'number' && Number.isFinite(preferredRoute.durationSeconds)
      ? Math.max(1, Math.round(preferredRoute.durationSeconds / 60))
      : estimateMinutes(distanceKm);

  return {
    distanceKm,
    durationMinutes,
    elevationGainMeters:
      typeof preferredRoute.elevationGain === 'number' && Number.isFinite(preferredRoute.elevationGain)
        ? preferredRoute.elevationGain
        : null,
    elevationLossMeters:
      typeof preferredRoute.elevationLoss === 'number' && Number.isFinite(preferredRoute.elevationLoss)
        ? preferredRoute.elevationLoss
        : null,
    ...routeSource(preferredRoute.source),
  } satisfies RouteMetrics;
}

/** Routes starting at a place, to one target or to all; a place has only a few. Failures count as "no route". */
async function fetchTravelTimeRows(accessToken: string, fromPoiId: string, toPoiId?: string) {
  try {
    return await fetchCollection<TravelTimeRow>(accessToken, 'TravelTimes', {
      select: ['ID', 'toPoi', 'durationSeconds', 'distanceMeters', 'travelMode', 'elevationGain', 'elevationLoss', 'source'],
      filter: `fromPoi eq ${fromPoiId}${toPoiId ? ` and toPoi eq ${toPoiId}` : ''}`,
      top: toPoiId ? 20 : 1000,
    });
  } catch {
    return [] as TravelTimeRow[];
  }
}

function resolveRouteMetricsByTargets(
  routeRows: TravelTimeRow[],
  targets: { toPoiId: string; fallbackDistanceKm?: number | null }[]
) {
  const normalizedTargets = normalizeIdList(targets.map((target) => target.toPoiId));
  const fallbackDistanceByToPoi = new Map(
    targets.map((target) => [
      safeNormalizedText(target.toPoiId),
      typeof target.fallbackDistanceKm === 'number' && Number.isFinite(target.fallbackDistanceKm)
        ? target.fallbackDistanceKm
        : null,
    ])
  );
  const metricsByToPoi = new Map<string, RouteMetrics>();

  const rowsByToPoi = new Map<string, TravelTimeRow[]>();
  for (const row of routeRows) {
    const toPoiKey = safeNormalizedText(row.toPoi);
    if (!toPoiKey) {
      continue;
    }

    const list = rowsByToPoi.get(toPoiKey);
    if (list) {
      list.push(row);
    } else {
      rowsByToPoi.set(toPoiKey, [row]);
    }
  }

  for (const toPoiId of normalizedTargets) {
    const normalizedToPoiId = safeNormalizedText(toPoiId);
    metricsByToPoi.set(
      normalizedToPoiId,
      resolveRouteMetrics(rowsByToPoi.get(normalizedToPoiId) ?? [], fallbackDistanceByToPoi.get(normalizedToPoiId) ?? null)
    );
  }

  return metricsByToPoi;
}

export async function fetchRouteMetrics(
  accessToken: string,
  fromPoiId: string,
  toPoiId: string,
  fallbackDistanceKm: number | null = null
) {
  const normalizedToPoiId = safeNormalizedText(toPoiId);
  const fallback =
    typeof fallbackDistanceKm === 'number' && Number.isFinite(fallbackDistanceKm) ? fallbackDistanceKm : null;
  const [target] = normalizeIdList([toPoiId]);
  const routeRows = target ? await fetchTravelTimeRows(accessToken, fromPoiId, target) : [];
  const metricsByToPoi = resolveRouteMetricsByTargets(routeRows, [{ toPoiId, fallbackDistanceKm: fallback }]);

  return metricsByToPoi.get(normalizedToPoiId) ?? createFallbackRouteMetrics(fallback);
}

function getVisitTimestamp(stamping: Stamping) {
  return stamping.visitedAt || stamping.createdAt;
}

function safeTrim(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function safeNormalizedText(value: unknown) {
  return safeTrim(value).toLowerCase();
}

function decodeUriComponentSafely(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeFriendToken(value: unknown) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return '';
    }

    return safeNormalizedText(decodeUriComponentSafely(trimmed));
  }

  if (typeof value === 'number') {
    return safeNormalizedText(String(value));
  }

  return '';
}

function normalizeFriendFieldParts(value: unknown) {
  if (value === null || value === undefined) {
    return [] as unknown[];
  }

  if (Array.isArray(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return [] as unknown[];
    }

    const parsed = parsePotentialJson(trimmed);
    if (Array.isArray(parsed)) {
      return parsed;
    }

    if (parsed && typeof parsed === 'object') {
      return [parsed];
    }

    return trimmed.split(/[;,]/);
  }

  return [value];
}

function tokenizeFriendField(value?: unknown) {
  if (!value) {
    return [];
  }

  const parts = normalizeFriendFieldParts(value);
  const tokens = new Set<string>();

  for (const part of parts) {
    if (part && typeof part === 'object') {
      const objectPart = part as Record<string, unknown>;
      const idToken = normalizeFriendToken(objectPart.ID ?? objectPart.id);
      const nameToken = normalizeFriendToken(objectPart.name ?? objectPart.Name);
      if (idToken) {
        tokens.add(idToken);
      }
      if (nameToken) {
        tokens.add(nameToken);
      }
      continue;
    }

    const token = normalizeFriendToken(part);
    if (token) {
      tokens.add(token);
    }
  }

  return [...tokens];
}

function stampContainsUserId(stamp: Stampbox, userId: string) {
  const normalizedUserId = normalizeFriendToken(userId);
  if (!normalizedUserId) {
    return false;
  }

  return tokenizeFriendField(stamp.stampedUserIds).includes(normalizedUserId);
}

function stampContainsUserName(stamp: Stampbox, name?: string) {
  const normalizedName = normalizeFriendToken(name);
  if (!normalizedName) {
    return false;
  }

  return tokenizeFriendField(stamp.stampedUsers).includes(normalizedName);
}

function stampContainsUser(stamp: Stampbox, user: { ID: string; name?: string }) {
  return stampContainsUserId(stamp, user.ID) || stampContainsUserName(stamp, user.name);
}

type StampboxWithExpandedData = Stampbox & {
  Stampings?: Stamping[];
  StampNotes?: StampNote[];
};

function normalizeStampNote(value?: Partial<StampNote> | null): StampNote | null {
  if (!value?.ID) {
    return null;
  }

  return {
    ID: value.ID,
    stamp_ID: value.stamp_ID,
    note: typeof value.note === 'string' ? value.note : '',
    createdBy: safeTrim(value.createdBy) || undefined,
    createdAt: value.createdAt,
    modifiedAt: value.modifiedAt,
  };
}

function normalizeUserToken(value?: string) {
  return safeTrim(value).toLowerCase();
}

function pickCurrentUserStampNote(notes: StampNote[], currentUserId?: string) {
  if (notes.length === 0) {
    return null;
  }

  const sortedNotes = notes.slice().sort((left, right) => {
    const leftModifiedAt = left.modifiedAt ? Date.parse(left.modifiedAt) : Number.NaN;
    const rightModifiedAt = right.modifiedAt ? Date.parse(right.modifiedAt) : Number.NaN;
    const leftCreatedAt = left.createdAt ? Date.parse(left.createdAt) : Number.NaN;
    const rightCreatedAt = right.createdAt ? Date.parse(right.createdAt) : Number.NaN;

    const leftTime = Number.isFinite(leftModifiedAt)
      ? leftModifiedAt
      : Number.isFinite(leftCreatedAt)
        ? leftCreatedAt
        : 0;
    const rightTime = Number.isFinite(rightModifiedAt)
      ? rightModifiedAt
      : Number.isFinite(rightCreatedAt)
        ? rightCreatedAt
        : 0;

    return rightTime - leftTime;
  });

  const normalizedCurrentUserId = normalizeUserToken(currentUserId);
  if (!normalizedCurrentUserId) {
    return normalizeStampNote(sortedNotes[0]);
  }

  const matchingNote = sortedNotes.find(
    (note) => normalizeUserToken(note.createdBy) === normalizedCurrentUserId
  );
  return normalizeStampNote(matchingNote ?? null);
}

/** Undefined when the server cannot deliver photos (e.g. an older backend); the title photo remains. */
async function fetchStampPhotos(stampId: string, accessToken?: string): Promise<StampPhoto[] | undefined> {
  const query = {
    select: ['url', 'caption', 'position'],
    filter: `stamp_ID eq ${stampId}`,
    orderBy: 'position asc',
  };
  try {
    const rows = accessToken
      ? await fetchCollection<StampPhoto>(accessToken, 'StampPhotos', query)
      : await fetchPublicCollection<StampPhoto>('StampPhotos', query);
    return rows.map(({ url, caption }) => ({ url, caption: caption || undefined }));
  } catch (error) {
    if (isUnsupportedByServer(error)) return undefined;
    throw error;
  }
}

async function fetchStampWithRecentStampings(
  accessToken: string,
  stampId: string,
  currentUserId?: string,
  groupUserIds?: string[]
) {
  const groupFilter = buildGroupStampingsFilter(groupUserIds);
  const stampFilter = combineODataFilters(groupFilter, `ID eq ${stampId}`);
  const stampSelect = [
    'ID',
    'number', 'stampType', 'catalogKey', 'themeKeys', 'sourceUrl', 'sourceCheckedAt', 'locationStatus', 'availability', 'identityStatus', 'activeNotices',
    'orderBy',
    'name',
    'description',
    'heroImageUrl',
    'image',
    'imageCaption',
    'validFrom',
    'validTo',
    'latitude',
    'longitude',
    'hasVisited',
    'groupFilterStampings',
    'groupSize',
    'totalGroupStampings',
    'stampedUserIds',
  ];

  try {
    const [rows, stampNotes] = await Promise.all([
      fetchCollection<StampboxWithExpandedData>(accessToken, 'Stampboxes', {
        select: stampSelect,
        expand: {
          Stampings: {
            select: ['ID', 'visitedAt', 'createdAt', 'createdBy', 'stamp_ID'],
          },
        },
        filter: stampFilter,
        top: 1,
      }),
      fetchGuidFilteredCollection<StampNote>(accessToken, 'StampNotes', 'stamp_ID', stampId, {
        select: ['ID', 'stamp_ID', 'note', 'createdBy', 'createdAt', 'modifiedAt'],
        orderBy: 'modifiedAt desc,createdAt desc',
        top: 50,
      }),
    ]);

    if (rows.length > 0) {
      const { Stampings: expandedStampings, ...stamp } = rows[0];
      const sortedStampings = (Array.isArray(expandedStampings) ? expandedStampings : []).sort((left, right) => {
        const leftVisitedAt = left.visitedAt ? Date.parse(left.visitedAt) : Number.NaN;
        const rightVisitedAt = right.visitedAt ? Date.parse(right.visitedAt) : Number.NaN;
        const leftCreatedAt = left.createdAt ? Date.parse(left.createdAt) : Number.NaN;
        const rightCreatedAt = right.createdAt ? Date.parse(right.createdAt) : Number.NaN;

        const leftTime = Number.isFinite(leftVisitedAt)
          ? leftVisitedAt
          : Number.isFinite(leftCreatedAt)
            ? leftCreatedAt
            : 0;
        const rightTime = Number.isFinite(rightVisitedAt)
          ? rightVisitedAt
          : Number.isFinite(rightCreatedAt)
            ? rightCreatedAt
            : 0;

        return rightTime - leftTime;
      });
      return {
        stamp: stamp as Stampbox,
        stampings: sortedStampings.slice(0, MAX_DETAIL_VISITS),
        myNote: pickCurrentUserStampNote(stampNotes, currentUserId),
      };
    }
  } catch (error) {
    // Fallback below for services that do not support this expand shape.
    if (!isUnsupportedByServer(error)) throw error;
  }

  const [stampRows, stampings, stampNotes] = await Promise.all([
    fetchCollection<Stampbox>(accessToken, 'Stampboxes', {
      select: stampSelect,
      filter: stampFilter,
      top: 1,
    }),
    currentUserId
      ? fetchCollection<Stamping>(accessToken, 'Stampings', {
          select: ['ID', 'visitedAt', 'createdAt', 'createdBy', 'stamp_ID'],
          filter: `stamp_ID eq ${stampId} and createdBy eq '${escapeODataString(currentUserId)}'`,
          orderBy: 'visitedAt desc,createdAt desc',
          top: MAX_DETAIL_VISITS,
        })
      : Promise.resolve([] as Stamping[]),
    fetchGuidFilteredCollection<StampNote>(accessToken, 'StampNotes', 'stamp_ID', stampId, {
      select: ['ID', 'stamp_ID', 'note', 'createdBy', 'createdAt', 'modifiedAt'],
      orderBy: 'modifiedAt desc,createdAt desc',
      top: 50,
    }),
  ]);

  const stamp = stampRows[0];
  if (!stamp) {
    throw new Error(`Stampboxes ${stampId} not found`);
  }

  return { stamp, stampings, myNote: pickCurrentUserStampNote(stampNotes, currentUserId) };
}

async function fetchGuidEntitiesByIds<T>(
  accessToken: string,
  entitySet: string,
  idField: string,
  ids: string[],
  query?: ODataQuery
) {
  const normalizedIds = normalizeIdList(ids);
  if (normalizedIds.length === 0) {
    return [] as T[];
  }

  const configuredTop = typeof query?.top === 'number' ? query.top : 0;
  const effectiveTop = Math.max(configuredTop, Math.max(20, normalizedIds.length * 5));
  return fetchCollection<T>(accessToken, entitySet, {
    ...(query ?? {}),
    top: effectiveTop,
    filter: normalizedIds.map((id) => `${idField} eq ${id}`).join(' or '),
  });
}

function buildStampboxModeFilter(mode: StampboxFetchMode) {
  const now = new Date();
  // A stable URL within the hour lets repeated list requests end in a 304 without a body.
  const currentHour = new Date(now);
  currentHour.setUTCMinutes(0, 0, 0);
  const nowIso = currentHour.toISOString();
  const year2000Iso = '2000-01-01T00:00:00Z';
  const startOfTodayIso = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const validTodayClause = `(validFrom eq null or validFrom le ${nowIso}) and (validTo eq null or validTo ge ${nowIso})`;
  return mode === 'validToday'
    ? validTodayClause
    : mode === 'all'
      ? `(validTo eq null or validTo gt ${year2000Iso} or validTo lt ${year2000Iso})`
      : mode === 'visited'
        ? `(hasVisited eq true) and ${validTodayClause}`
        : mode === 'open'
          ? `((hasVisited eq false or hasVisited eq null) and ${validTodayClause})`
          : mode === 'relocated'
            ? `(validTo ne null and validTo lt ${startOfTodayIso})`
            : undefined;
}

function getStampboxCollator() {
  try {
    const collator = new Intl.Collator(undefined, { numeric: true });
    return collator.resolvedOptions().numeric ? collator : null;
  } catch {
    // Some native runtimes lack Intl.Collator or reject numeric collation.
    return null;
  }
}

function sortStampboxes(rows: Stampbox[]) {
  const collator = getStampboxCollator();
  return rows.slice().sort((left, right) => {
    const leftKey = left.orderBy || left.number || '';
    const rightKey = right.orderBy || right.number || '';
    if (collator) return collator.compare(leftKey, rightKey);
    return leftKey.localeCompare(rightKey, undefined, { numeric: true });
  });
}

const STAMPBOX_LIST_SELECT_FIELDS = [
  'ID',
  'number', 'stampType', 'catalogKey', 'themeKeys', 'locationStatus', 'availability', 'identityStatus', 'activeNotices',
  'orderBy',
  'name',
  'description',
  'heroImageUrl',
  'image',
  'imageCaption',
  'validTo',
  'latitude',
  'longitude',
] as const;

const STAMPBOX_DETAIL_ONLY_SELECT_FIELDS = [
  'sourceUrl',
  'sourceCheckedAt',
  'validFrom',
] as const;

export async function fetchStampboxes(
  accessToken: string,
  mode: StampboxFetchMode = 'default',
  groupUserIds?: string[],
  options?: { includeDetails?: boolean }
) {
  const filter = combineODataFilters(
    buildGroupStampingsFilter(groupUserIds),
    buildStampboxModeFilter(mode)
  );

  const rows = await fetchCollection<Stampbox>(accessToken, 'Stampboxes', {
    select: [
      ...STAMPBOX_LIST_SELECT_FIELDS,
      ...(options?.includeDetails ? STAMPBOX_DETAIL_ONLY_SELECT_FIELDS : []),
      'hasVisited',
      'myVisitCount',
      'groupSize',
      'totalGroupStampings',
      'stampedUserIds',
    ],
    orderBy: 'orderBy asc',
    top: 1000,
    ...(filter ? { filter } : {}),
  });

  return sortStampboxes(rows);
}

/** Load only the fixed requirement locations for a badge, never the entire catalog. */
export async function fetchBadgeStampboxes(accessToken: string, stampIds: readonly string[]): Promise<Stampbox[]> {
  const ids = [...new Set(stampIds.map(id => id.trim()).filter(Boolean))];
  if (!ids.length) return [];
  return sortStampboxes(await fetchCollection<Stampbox>(accessToken, 'Stampboxes', {
    select: ['ID', 'number', 'name', 'description', 'heroImageUrl', 'image', 'imageCaption', 'hasVisited'],
    filter: ids.map(id => buildStringEqualsFilter('ID', id)).join(' or '),
    orderBy: 'orderBy asc',
    top: ids.length,
  }));
}

export async function fetchParkingSpots(accessToken: string) {
  return fetchCollection<ParkingSpot>(accessToken, 'ParkingSpots', {
    select: ['ID', 'name', 'description', 'image', 'latitude', 'longitude'],
    top: 1000,
  });
}

export async function fetchMapData(
  accessToken: string,
  currentUserId?: string,
  prefetchedStamps?: Stampbox[],
  prefetchedLatestVisited?: LatestVisitedStamp | null,
  stampboxFetchMode: StampboxFetchMode = 'default',
  groupUserIds?: string[],
  prefetchedParkingSpots?: ParkingSpot[]
) {
  const effectiveGroupUserIds = normalizeIdList([
    ...(currentUserId ? [currentUserId] : []),
    ...(groupUserIds ?? []),
  ]);
  const [stamps, parkingSpots, latestVisited] = await Promise.all([
    prefetchedStamps
      ? Promise.resolve(prefetchedStamps)
      : fetchStampboxes(accessToken, stampboxFetchMode, effectiveGroupUserIds),
    prefetchedParkingSpots
      ? Promise.resolve(prefetchedParkingSpots)
      : fetchParkingSpots(accessToken),
    prefetchedLatestVisited !== undefined
      ? Promise.resolve(prefetchedLatestVisited)
      : currentUserId
        ? fetchLatestVisitedStamp(accessToken, currentUserId)
        : Promise.resolve(null),
  ]);

  const latestVisitByStampId = new Map<string, string>();
  if (latestVisited?.stampId && latestVisited.visitedAt) {
    latestVisitByStampId.set(latestVisited.stampId, latestVisited.visitedAt);
  }

  return {
    stamps: stamps.map((stamp) => {
      const visitedAt = latestVisitByStampId.get(stamp.ID);
      const hasVisited = Boolean(stamp.hasVisited || visitedAt);

      return {
        ...stamp,
        hasVisited,
        visitedAt,
        kind: hasVisited ? ('visited-stamp' as const) : ('open-stamp' as const),
      };
    }),
    parkingSpots: parkingSpots.map((parkingSpot) => ({
      ...parkingSpot,
      kind: 'parking' as const,
    })),
  } satisfies MapData;
}

export async function fetchPublicStampboxes(mode: StampboxFetchMode = 'default') {
  if (isStaticWebsite) return staticStampboxes(mode);
  const filter = buildStampboxModeFilter(mode);

  const rows = await fetchPublicCollection<Stampbox>('Stampboxes', {
    select: [...STAMPBOX_LIST_SELECT_FIELDS],
    orderBy: 'orderBy asc',
    top: 1000,
    ...(filter ? { filter } : {}),
  });

  return sortStampboxes(rows).map((stamp) => ({
    ...stamp,
    hasVisited: false,
    totalGroupStampings: 0,
    stampedUsers: [],
    stampedUserIds: [],
  }));
}

export async function fetchPublicMapData(
  prefetchedStamps?: Stampbox[] | Promise<Stampbox[]>,
  stampboxFetchMode: StampboxFetchMode = 'default'
) {
  const [stamps, parkingSpots] = await Promise.all([
    prefetchedStamps ?? fetchPublicStampboxes(stampboxFetchMode),
    isStaticWebsite ? loadStaticCatalogue().then((data) => data.parkingSpots) : fetchPublicCollection<ParkingSpot>('ParkingSpots', {
      select: ['ID', 'name', 'description', 'image', 'latitude', 'longitude'],
      top: 1000,
    }),
  ]);

  return {
    stamps: stamps.map((stamp) => ({
      ...stamp,
      hasVisited: false,
      kind: 'open-stamp' as const,
    })),
    parkingSpots: parkingSpots.map((parkingSpot) => ({
      ...parkingSpot,
      kind: 'parking' as const,
    })),
  } satisfies MapData;
}

export async function fetchPublicStampDetail(stampId: string) {
  const [stamp, photos] = isStaticWebsite
    ? [(await staticStampboxes('all')).find((item) => item.ID === stampId), undefined]
    : await Promise.all([fetchPublicEntityById<Stampbox>('Stampboxes', stampId, [
    [
      '$select',
      'ID,number,stampType,catalogKey,themeKeys,sourceUrl,sourceCheckedAt,locationStatus,availability,identityStatus,activeNotices,orderBy,name,description,heroImageUrl,image,imageCaption,validFrom,validTo,latitude,longitude',
    ],
  ]), fetchStampPhotos(stampId)]);

  if (!stamp) throw new Error('Stempelstelle nicht gefunden.');
  return {
    stamp: {
      ...stamp,
      photos,
      hasVisited: false,
      totalGroupStampings: 0,
      stampedUsers: [],
      stampedUserIds: [],
    },
    nearbyStamps: [],
    nearbyParking: [],
    friendVisits: [],
    myVisits: [],
    myNote: null,
  } satisfies StampDetailData;
}

export async function fetchPublicParkingDetail(parkingId: string) {
  const parking = isStaticWebsite
    ? (await loadStaticCatalogue()).parkingSpots.find((item) => item.ID === parkingId)
    : await fetchPublicEntityById<ParkingSpot>('ParkingSpots', parkingId, [
    ['$select', 'ID,name,description,image,latitude,longitude'],
  ]);

  if (!parking) throw new Error('Parkplatz nicht gefunden.');
  return {
    parking,
    nearbyStamps: [],
    nearbyParking: [],
  } satisfies ParkingDetailData;
}

function normalizeTourDetailResponse(rawValue: unknown) {
  const value = (rawValue && typeof rawValue === 'object' ? rawValue : {}) as Record<string, unknown>;
  const path = Array.isArray(value.path) ? value.path : [];
  const normalizedPath = path
    .map((entry) => normalizeTourPathEntry(entry as TourPathRow))
    .filter((entry) => entry.tour_ID || entry.travelTime_ID);
  const aggregatedMetrics = aggregateTourMetricsFromPath(normalizedPath);

  return {
    stampCount: toRoundedNumberOrNull(value.stampCount),
    newStampCountForUser: toRoundedNumberOrNull(value.newStampCountForUser),
    distance: aggregatedMetrics.distance ?? toFiniteNumber(value.distance),
    duration: aggregatedMetrics.duration ?? toFiniteNumber(value.duration),
    id: safeTrim(value.id),
    groupSize: toRoundedNumberOrNull(value.groupSize),
    averageGroupStampings: toFiniteNumber(value.averageGroupStampings ?? value.AverageGroupStampings),
    path: normalizedPath,
  } satisfies TourDetailResponse;
}

function normalizeTourUpdateResponse(rawValue: unknown) {
  const value = (rawValue && typeof rawValue === 'object' ? rawValue : {}) as Record<string, unknown>;
  const path = Array.isArray(value.path) ? value.path : [];
  const normalizedPath = path
    .map((entry) => normalizeTourPathEntry(entry as TourPathRow))
    .filter((entry) => entry.tour_ID || entry.travelTime_ID);
  const aggregatedMetrics = aggregateTourMetricsFromPath(normalizedPath);

  return {
    ID: safeTrim(value.ID),
    distance: aggregatedMetrics.distance ?? toFiniteNumber(value.distance),
    duration: aggregatedMetrics.duration ?? toFiniteNumber(value.duration),
    stampCount: toRoundedNumberOrNull(value.stampCount),
    newStampCountForUser: toRoundedNumberOrNull(value.newStampCountForUser),
    idListTravelTimes: safeTrim(value.idListTravelTimes),
    ...normalizeTourElevation(value, normalizedPath),
    path: normalizedPath,
  } satisfies TourUpdateResponse;
}

const HIKING_ROUTE_RELAXATION_REASONS: HikingRouteRelaxationReason[] = [
  'moreParking',
  'fewerStamps',
  'longerDuration',
  'fartherStart',
  'alreadyStamped',
];

function normalizeHikingRouteRelaxation(rawValue: unknown): HikingRouteRelaxation | null {
  const value = (rawValue && typeof rawValue === 'object' ? rawValue : {}) as Record<string, unknown>;
  const stage = toRoundedNumberOrNull(value.stage);
  if (stage === null || stage < 1 || stage > 5) return null;
  return {
    stage,
    reasons: (Array.isArray(value.reasons) ? value.reasons : []).filter(
      (reason): reason is HikingRouteRelaxationReason =>
        HIKING_ROUTE_RELAXATION_REASONS.includes(reason as HikingRouteRelaxationReason)
    ),
    maxDuration: toRoundedNumberOrNull(value.maxDuration) ?? 0,
    minStampCount: toRoundedNumberOrNull(value.minStampCount) ?? 0,
    startDistanceMeters: toRoundedNumberOrNull(value.startDistanceMeters),
  };
}

function normalizeHikingRouteDrive(rawValue: unknown): HikingRouteDrive | undefined {
  const value = (rawValue && typeof rawValue === 'object' ? rawValue : {}) as Record<string, unknown>;
  const durationSeconds = toRoundedNumberOrNull(value.durationSeconds);
  const distanceMeters = toRoundedNumberOrNull(value.distanceMeters);
  return durationSeconds === null || distanceMeters === null ? undefined : { durationSeconds, distanceMeters };
}

function normalizeHikingRouteCalculationResponse(rawValue: unknown) {
  const value = (rawValue && typeof rawValue === 'object' ? rawValue : {}) as Record<string, unknown>;
  const rawResults = Array.isArray(value.results) ? value.results : [];
  return {
    searchLimited: value.searchLimited === true,
    startParkingDistance: toRoundedNumberOrNull(value.startParkingDistance),
    relaxation: normalizeHikingRouteRelaxation(value.relaxation),
    results: rawResults.map((rawResult) => {
      const result = rawResult as Record<string, unknown>;
      const detail = normalizeTourDetailResponse(result);
      return {
        ...detail,
        previewSvg: safeTrim(result.previewSvg) || undefined,
        idListTravelTimes: safeTrim(result.idListTravelTimes) || safeTrim(result.id),
        matchingStampCount: toRoundedNumberOrNull(result.matchingStampCount) ?? 0,
        ...normalizeTourElevation(result, detail.path),
        driveThere: normalizeHikingRouteDrive(result.driveThere),
        driveBack: normalizeHikingRouteDrive(result.driveBack),
      } satisfies HikingRouteResult;
    }).filter((result) => Boolean(result.id && result.path.length)),
  } satisfies HikingRouteCalculationResponse;
}

const TOURS_PAGE_SIZE = 250;

async function fetchTourRows(accessToken: string, query: ODataQuery & { select: string[] }) {
  try {
    return await fetchCollection<TourRow>(accessToken, 'Tours', {
      ...query,
      select: [...query.select, 'elevationIncomplete'],
    });
  } catch (error) {
    // An older backend rejects the field it does not know; the tours load without it.
    if (error instanceof HttpStatusError && error.status === 400) {
      return fetchCollection<TourRow>(accessToken, 'Tours', query);
    }
    throw error;
  }
}

/** Loads every tour, so search and filters on the overview never miss older ones. */
export async function fetchTours(accessToken: string, groupUserIds: string[] = []) {
  const groupFilter = normalizeIdList(groupUserIds).join(',');
  const query = {
    select: [
      'ID',
      'name',
      'distance',
      'duration',
      'stampCount',
      'newStampCountForUser',
      'idListTravelTimes',
      'previewSvg',
      'previewImageVersion',
      'totalElevationGain',
      'totalElevationLoss',
      'createdBy',
      'createdAt',
      'groupFilterStampings',
      'AverageGroupStampings',
    ],
    expand: {
      creator: {
        select: ['name', 'picture'],
      },
    },
    orderBy: ['createdAt desc', 'ID asc'],
    top: TOURS_PAGE_SIZE,
    ...(groupFilter ? { filter: buildStringNotEqualsFilter('groupFilterStampings', groupFilter) } : {}),
  };

  // Keyed by ID: a tour created between two requests shifts the pages and repeats a row.
  const rows = new Map<string, TourRow>();
  for (let skip = 0; ; skip += TOURS_PAGE_SIZE) {
    const page = await fetchTourRows(accessToken, skip ? { ...query, skip } : query);
    for (const row of page) rows.set(row.ID, row);
    if (page.length < TOURS_PAGE_SIZE) break;
  }

  return [...rows.values()].map((row) => normalizeTourRow(row));
}

export async function fetchTourById(accessToken: string, tourId: string, groupUserIds: string[] = []) {
  const normalizedTourId = safeTrim(tourId);
  if (!normalizedTourId) {
    throw new Error('Tour ID is required');
  }

  const groupFilter = normalizeIdList(groupUserIds).join(',');
  const rows = await fetchTourRows(accessToken, {
    select: [
      'ID',
      'name',
      'distance',
      'duration',
      'stampCount',
      'newStampCountForUser',
      'idListTravelTimes',
      'previewSvg',
      'previewImageVersion',
      'totalElevationGain',
      'totalElevationLoss',
      'createdBy',
      'createdAt',
      'groupFilterStampings',
      'AverageGroupStampings',
    ],
    expand: {
      creator: {
        select: ['name', 'picture'],
      },
    },
    top: 1,
    filter: combineODataFilters(
      `ID eq ${normalizedTourId}`,
      groupFilter ? buildStringNotEqualsFilter('groupFilterStampings', groupFilter) : undefined
    ),
  });

  if (rows.length > 0) {
    return normalizeTourRow(rows[0]);
  }

  throw new HttpStatusError(404, 'Tour not found');
}

export const NEW_TOUR_DEFAULT_NAME = 'Neue Tour';

export async function createTour(
  accessToken: string,
  payload: {
    /** Client ID that makes a repeated request recognizable, see createTourOnce. */
    ID?: string;
    name: string;
    idListTravelTimes?: string;
    groupFilterStampings?: string;
  },
  signal?: AbortSignal
) {
  const response = await mutateOData<unknown>(accessToken, buildUrl('Tours'), {
    method: 'POST',
    ...(signal ? { signal } : {}),
    body: JSON.stringify({
      ...(payload.ID ? { ID: payload.ID } : {}),
      name: safeTrim(payload.name) || NEW_TOUR_DEFAULT_NAME,
      idListTravelTimes: safeTrim(payload.idListTravelTimes),
      ...(safeTrim(payload.groupFilterStampings)
        ? { groupFilterStampings: safeTrim(payload.groupFilterStampings) }
        : {}),
    }),
  });

  const parsed = unwrapODataEnvelope(response);
  if (!parsed || typeof parsed !== 'object' || !('ID' in parsed)) {
    throw new Error('Unexpected create tour response payload');
  }

  const tour = normalizeTourRow(parsed as TourRow);
  if (tour.idListTravelTimes) void prepareTourPreviewImage(tour.ID);
  return tour;
}

/**
 * Repeating this with the same `attempt` never creates a second tour, even if the response
 * to the first request was lost: the server rejects the known ID and the tour is reused.
 */
export async function createTourOnce(
  accessToken: string,
  userId: string | undefined,
  payload: { name: string; idListTravelTimes?: string; groupFilterStampings?: string },
  attempt: { ID: string },
  signal: AbortSignal
) {
  // The token can arrive after the time limit; the user was already told that it failed.
  if (signal.aborted) throw new Error('Aborted');
  try {
    return await createTour(accessToken, { ...payload, ID: attempt.ID }, signal);
  } catch (error) {
    // Duplicate keys are 400 or 409; backends without that mapping answer 500.
    if (!(error instanceof HttpStatusError) || ![400, 409, 500].includes(error.status)) throw error;
    const response = await fetch(buildUrl(`Tours(${attempt.ID})`), {
      signal,
      headers: {
        Accept: COMPACT_ODATA_ACCEPT,
        Prefer: COMPACT_ODATA_PREFER,
        Authorization: `${appConfig.authMode === 'basic' ? 'Basic' : 'Bearer'} ${accessToken}`,
      },
    });
    if (response.status === 401) throw unauthorizedError(accessToken);
    if (response.status === 404) throw error;
    if (!response.ok) throw new HttpStatusError(response.status, 'Die Tour konnte nicht überprüft werden.');
    const existing = normalizeTourRow((await response.json()) as TourRow);
    if (
      existing.createdBy === userId &&
      existing.name === (safeTrim(payload.name) || NEW_TOUR_DEFAULT_NAME) &&
      safeTrim(existing.idListTravelTimes) === safeTrim(payload.idListTravelTimes)
    ) {
      return existing;
    }
    // Found in the list and edited since: cancelling a "new" tour would delete that work.
    attempt.ID = randomUUID();
    return createTour(accessToken, { ...payload, ID: attempt.ID }, signal);
  }
}

export async function deleteTour(accessToken: string, tourId: string) {
  const normalizedTourId = safeTrim(tourId);
  if (!normalizedTourId) {
    throw new Error('Tour ID is required');
  }

  const paths = [
    `Tours(${normalizedTourId})`,
    `Tours(guid'${escapeODataString(normalizedTourId)}')`,
    buildStringKeyPath('Tours', normalizedTourId),
  ];

  for (const path of paths) {
    try {
      return await mutateOData<null>(accessToken, buildUrl(path), {
        method: 'DELETE',
      });
    } catch (error) {
      if (error instanceof HttpStatusError && (error.status === 400 || error.status === 404)) {
        continue;
      }

      throw error;
    }
  }

  throw new HttpStatusError(404, 'Tour not found');
}

export async function updateTourName(accessToken: string, payload: { tourId: string; name: string }) {
  const normalizedTourId = safeTrim(payload.tourId);
  const normalizedName = safeTrim(payload.name);

  if (!normalizedTourId) {
    throw new Error('Tour ID is required');
  }

  if (!normalizedName) {
    throw new Error('Tour name is required');
  }

  const paths = [
    `Tours(${normalizedTourId})`,
    `Tours(guid'${escapeODataString(normalizedTourId)}')`,
    buildStringKeyPath('Tours', normalizedTourId),
  ];

  for (const path of paths) {
    try {
      return await mutateOData<null>(accessToken, buildUrl(path), {
        method: 'PATCH',
        body: JSON.stringify({
          name: normalizedName,
        }),
      });
    } catch (error) {
      if (error instanceof HttpStatusError && (error.status === 400 || error.status === 404)) {
        continue;
      }

      throw error;
    }
  }

  throw new HttpStatusError(404, 'Tour not found');
}

export async function fetchTourPath(accessToken: string, tourId: string) {
  const normalizedTourId = safeTrim(tourId);
  if (!normalizedTourId) {
    return [] as TourPathEntry[];
  }

  // A failed refresh must reject so React Query retains an existing offline path.
  // Only a successful empty response represents a tour with no route segments.
  const filter = `tour_ID eq ${normalizedTourId}`;
  const [rows, startLegs] = await Promise.all([
    fetchTourPathRows(accessToken, filter, 600),
    fetchTourStartLegs(accessToken, filter),
  ]);
  const path = [...rows.map(row => normalizeTourPathEntry(row)), ...startLegs];
  return path.length
    ? path.sort((left, right) => left.rank - right.rank)
    : fetchSingleStops(accessToken, [normalizedTourId]);
}

/** Others see a tour from a start to a single stop without any walk, but still with this stop. */
async function fetchSingleStops(accessToken: string, tourIds: string[]) {
  const rows = await fetchCollection<{ tour_ID: string; onlyStop: string }>(accessToken, 'TourSingleStops', [
    ['$select', 'tour_ID,onlyStop'],
    ['$filter', `tour_ID in (${tourIds.join(',')})`],
  ]);
  return rows.map(({ tour_ID, onlyStop }) => normalizeTourPathEntry({
    tour_ID, rank: 0, travelTime: { ID: `stop:${tour_ID}`, toPoi: onlyStop },
  }));
}

/** The walks from and to the own, freely chosen start of tours. Others get none of them. */
async function fetchTourStartLegs(accessToken: string, filter: string) {
  const starts = await fetchCollection<TourStartRow>(accessToken, 'TourStarts', [
    ['$select', 'tour_ID,latitude,longitude,legs'],
    ['$filter', filter],
  ]);
  return starts.flatMap(({ tour_ID, latitude, longitude, legs }) => typeof legs !== 'string' ? [] : withStartPin(
    (JSON.parse(legs) as TourPathRow[]).map(row => normalizeTourPathEntry(row)),
    safeTrim(tour_ID),
    { latitude: Number(latitude), longitude: Number(longitude) }
  ));
}

/** The server names the start of a tour by the ID of the tour. */
function withStartPin(path: TourPathEntry[], tourId: string, start: { latitude: number; longitude: number }) {
  const pin = startPinId(start);
  const named = (id?: string) => id?.toLowerCase() === tourId.toLowerCase() ? pin : id;
  return path.map((entry) => entry.travelTime ? {
    ...entry,
    travelTime: { ...entry.travelTime, fromPoi: named(entry.travelTime.fromPoi), toPoi: named(entry.travelTime.toPoi) },
  } : entry);
}

function fetchTourPathRows(accessToken: string, filter: string, top: number) {
  return fetchCollection<TourPathRow>(accessToken, 'Tour2TravelTime', [
    ['$select', 'tour_ID,travelTime_ID,rank'],
    ['$filter', filter],
    [
      '$expand',
      'travelTime($select=ID,positionString,fromPoi,toPoi,durationSeconds,distanceMeters,travelMode,elevationGain,elevationLoss,source)',
    ],
    ['$orderby', 'rank asc'],
    ['$top', top],
  ]);
}

// CAP cuts every response off after 1,000 rows.
const TOUR_PATHS_ROW_LIMIT = 1000;

/** Loads the paths of several tours at once. Every requested tour gets an entry, also without segments. */
export async function fetchTourPaths(accessToken: string, tourIds: string[]) {
  const filter = `tour_ID in (${tourIds.join(',')})`;
  const [rows, startLegs] = await Promise.all([
    fetchTourPathRows(accessToken, filter, TOUR_PATHS_ROW_LIMIT),
    fetchTourStartLegs(accessToken, filter),
  ]);
  // A full response may lack segments of any tour in it.
  if (rows.length >= TOUR_PATHS_ROW_LIMIT) {
    throw Object.assign(new Error('Too many route segments for one request'), { name: 'TruncatedResponseError' });
  }
  const paths = new Map<string, TourPathEntry[]>(tourIds.map(id => [id, []]));
  for (const entry of [...rows.map(row => normalizeTourPathEntry(row)), ...startLegs]) paths.get(entry.tour_ID)?.push(entry);
  for (const path of paths.values()) path.sort((left, right) => left.rank - right.rank);
  const empty = tourIds.filter(id => !paths.get(id)?.length);
  if (empty.length) for (const entry of await fetchSingleStops(accessToken, empty)) paths.get(entry.tour_ID)?.push(entry);
  return paths;
}

export async function fetchTransientTourByIdListTravelTimes(
  accessToken: string,
  idListTravelTimes: string
) {
  const value = safeTrim(idListTravelTimes);
  const payload = await fetchOData<unknown>(
    accessToken,
    buildUrl('getTourByIdListTravelTimes', [
      ['idListTravelTimes', `'${escapeODataString(value)}'`],
    ])
  );
  const parsed = parseODataFunctionResult<unknown>(payload, 'getTourByIdListTravelTimes');
  return normalizeTourDetailResponse(parsed);
}

export async function updateTourByPOIList(
  accessToken: string,
  payload: {
    TourID: string;
    /** May begin and end with a start pin. */
    POIList: string;
  }
) {
  const { stopIds, start } = splitStartPin(safeTrim(payload.POIList).split(';'));
  const response = await mutateOData<unknown>(accessToken, buildUrl('updateTourByPOIList'), {
    method: 'POST',
    body: JSON.stringify({
      TourID: safeTrim(payload.TourID),
      POIList: stopIds.join(';'),
      ...(start && { latitudeStart: start.latitude, longitudeStart: start.longitude, returnToStart: start.returns }),
    }),
  });

  const parsed = parseODataFunctionResult<unknown>(response, 'updateTourByPOIList');
  void prepareTourPreviewImage(safeTrim(payload.TourID));
  const update = normalizeTourUpdateResponse(parsed);
  return start ? { ...update, path: withStartPin(update.path, safeTrim(payload.TourID), start) } : update;
}

export async function fetchAllPointsOfInterest(accessToken: string) {
  const rows = await fetchCollection<PointOfInterestRow>(accessToken, 'AllPointsOfInterest', {
    select: [
      'ID',
      'name',
      'poiType',
      'stampNumber',
      'orderBy',
      'latitude',
      'longitude',
      'heroImageUrl',
      'imageCaption',
      'description',
    ],
    orderBy: 'orderBy asc',
    top: 1000,
  });

  return rows.map((row) => normalizePointOfInterestRow(row));
}

export async function calculateHikingRoute(accessToken: string, payload: HikingRouteParameters) {
  const response = await mutateOData<unknown>(accessToken, buildUrl('searchHikingRoutes'), {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return normalizeHikingRouteCalculationResponse(parseODataFunctionResult(response, 'searchHikingRoutes'));
}

export type GuestHikingRouteParameters = Pick<HikingRouteParameters,
  'maxDuration' | 'maxDistance' | 'minStampCount' | 'latitudeStart' | 'longitudeStart' | 'ensureResult'>;

// Guests plan a solo walking round through the public service; saving it needs an account.
export async function calculateGuestHikingRoute(payload: GuestHikingRouteParameters) {
  assertLiveBackend();
  const response = await fetch(buildUrl('searchGuestHikingRoutes', undefined, 'public'), {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const errorBody = await readErrorBody(response);
    throw new HttpStatusError(response.status, errorBody || `Request failed with status ${response.status}`, errorBody);
  }
  return normalizeHikingRouteCalculationResponse(
    parseODataFunctionResult(await response.json(), 'searchGuestHikingRoutes')
  );
}

export async function fetchLatestVisitedStamp(accessToken: string, currentUserId?: string) {
  if (!currentUserId) {
    return null;
  }

  const latestStamping = await fetchCollection<Stamping>(accessToken, 'Stampings', {
    select: ['ID', 'visitedAt', 'createdAt', 'createdBy', 'stamp_ID'],
    filter: buildStringEqualsFilter('createdBy', currentUserId),
    orderBy: 'visitedAt desc,createdAt desc',
    top: 1,
    expand: {
      stamp: {
        select: ['ID', 'number', 'name'],
      },
    },
  });

  const latestVisit = latestStamping[0];
  const expandedStamp = latestVisit?.stamp;
  const stampId = expandedStamp?.ID || latestVisit?.stamp_ID;
  if (!stampId) {
    return null;
  }

  const stamp =
    expandedStamp ??
    (await fetchEntityById<Stampbox>(accessToken, 'Stampboxes', stampId, [['$select', 'ID,number,name']]));

  return {
    stampId: stamp.ID,
    stampNumber: stamp.number,
    stampName: stamp.name || 'Stempelstelle',
    visitedAt: getVisitTimestamp(latestVisit),
  } satisfies LatestVisitedStamp;
}

export async function fetchCurrentUserProfile(accessToken: string) {
  const currentUser = await fetchCurrentUserRecord(accessToken);

  return {
    id: currentUser.ID,
    name: currentUser.name || currentUser.ID,
    picture: currentUser.picture,
    onboardingCompleted: currentUser.onboardingCompleted,
    roles: normalizeRoleTokens(currentUser.roles),
  } satisfies CurrentUserProfileData;
}

function assertValidLatitudeLongitude(latitude: number, longitude: number) {
  if (latitude < -90 || latitude > 90) {
    throw new Error('Latitude must be between -90 and 90.');
  }

  if (longitude < -180 || longitude > 180) {
    throw new Error('Longitude must be between -180 and 180.');
  }
}

function normalizeAdminStampboxCreatePayload(payload: AdminStampboxMutationInput) {
  const name = safeTrim(payload.name);
  const description = safeTrim(payload.description);
  const heroImageUrl = safeTrim(payload.heroImageUrl);
  const imageCaption = safeTrim(payload.imageCaption);
  debugger
  const validFrom = safeTrim(payload.validFrom);
  const validTo = safeTrim(payload.validTo);
  const number = safeTrim(payload.number);
  const orderBy = safeTrim(payload.orderBy);
  const latitude = toFiniteNumber(payload.latitude);
  const longitude = toFiniteNumber(payload.longitude);

  if (!name) {
    throw new Error('Stampbox name is required.');
  }

  if (latitude === null || longitude === null) {
    throw new Error('Latitude and longitude are required.');
  }

  assertValidLatitudeLongitude(latitude, longitude);

  return {
    name,
    description: description || undefined,
    heroImageUrl: heroImageUrl || undefined,
    imageCaption: imageCaption || undefined,
    ...(payload.photos?.length ? { photos: payload.photos } : {}),
    validFrom: validFrom || new Date("2000-01-01T00:00:00.000Z").toISOString(),
    validTo: validTo || new Date("2037-12-31T23:00:01.000Z").toISOString(),
    latitude,
    longitude,
    number: number || undefined,
    orderBy: orderBy || undefined,
  };
}

function normalizeAdminStampboxUpdatePayload(payload: Partial<AdminStampboxMutationInput>) {
  const updatePayload: Partial<AdminStampboxMutationInput> = {};
  debugger

  if ('name' in payload) {
    const name = safeTrim(payload.name);
    if (!name) {
      throw new Error('Stampbox name cannot be empty.');
    }
    updatePayload.name = name;
  }

  if ('description' in payload) {
    updatePayload.description = safeTrim(payload.description);
  }

  if ('heroImageUrl' in payload) {
    updatePayload.heroImageUrl = safeTrim(payload.heroImageUrl);
  }

  if ('imageCaption' in payload) {
    updatePayload.imageCaption = safeTrim(payload.imageCaption);
  }

  if (payload.photos) {
    updatePayload.photos = payload.photos;
  }

  if ('validFrom' in payload) {
    updatePayload.validFrom = safeTrim(payload.validFrom);
  }

  if ('validTo' in payload) {
    updatePayload.validTo = safeTrim(payload.validTo);
  }

  if ('number' in payload) {
    updatePayload.number = safeTrim(payload.number);
  }

  if ('orderBy' in payload) {
    updatePayload.orderBy = safeTrim(payload.orderBy);
  }

  const hasLatitude = 'latitude' in payload;
  const hasLongitude = 'longitude' in payload;

  if (hasLatitude || hasLongitude) {
    const latitude = hasLatitude ? toFiniteNumber(payload.latitude) : null;
    const longitude = hasLongitude ? toFiniteNumber(payload.longitude) : null;

    if (latitude === null || longitude === null) {
      throw new Error('Latitude and longitude must both be valid numbers when updating location.');
    }

    assertValidLatitudeLongitude(latitude, longitude);
    updatePayload.latitude = latitude;
    updatePayload.longitude = longitude;
  }

  if (Object.keys(updatePayload).length === 0) {
    throw new Error('No stampbox fields to update.');
  }

  return updatePayload;
}

function normalizeAdminParkingSpotCreatePayload(payload: AdminParkingSpotMutationInput) {
  const name = safeTrim(payload.name);
  const description = safeTrim(payload.description);
  const image = safeTrim(payload.image);
  const latitude = toFiniteNumber(payload.latitude);
  const longitude = toFiniteNumber(payload.longitude);

  if (!name) {
    throw new Error('Parking spot name is required.');
  }

  if (latitude === null || longitude === null) {
    throw new Error('Latitude and longitude are required.');
  }

  assertValidLatitudeLongitude(latitude, longitude);

  return {
    name,
    description: description || undefined,
    image: image || undefined,
    latitude,
    longitude,
  };
}

function normalizeAdminParkingSpotUpdatePayload(payload: Partial<AdminParkingSpotMutationInput>) {
  const updatePayload: Partial<AdminParkingSpotMutationInput> = {};

  if ('name' in payload) {
    const name = safeTrim(payload.name);
    if (!name) {
      throw new Error('Parking spot name cannot be empty.');
    }
    updatePayload.name = name;
  }

  if ('description' in payload) {
    updatePayload.description = safeTrim(payload.description);
  }

  if ('image' in payload) {
    updatePayload.image = safeTrim(payload.image);
  }

  const hasLatitude = 'latitude' in payload;
  const hasLongitude = 'longitude' in payload;

  if (hasLatitude || hasLongitude) {
    const latitude = hasLatitude ? toFiniteNumber(payload.latitude) : null;
    const longitude = hasLongitude ? toFiniteNumber(payload.longitude) : null;

    if (latitude === null || longitude === null) {
      throw new Error('Latitude and longitude must both be valid numbers when updating location.');
    }

    assertValidLatitudeLongitude(latitude, longitude);
    updatePayload.latitude = latitude;
    updatePayload.longitude = longitude;
  }

  if (Object.keys(updatePayload).length === 0) {
    throw new Error('No parking spot fields to update.');
  }

  return updatePayload;
}

const NEIGHBOR_STAMP_SELECT_FIELDS = [
  'ID',
  'number',
  'name',
  'heroImageUrl',
  'image',
  'imageCaption',
  'activeNotices',
];

export async function fetchStampDetail(
  accessToken: string,
  stampId: string,
  currentUserId?: string,
  groupUserIds?: string[],
  prefetchedFriends?: MyFriend[]
) {
  const effectiveGroupUserIds = normalizeIdList([
    ...(currentUserId ? [currentUserId] : []),
    ...(groupUserIds ?? []),
  ]);
  const [{ stamp: stampRow, stampings, myNote }, photos, loadedNeighborStamps, loadedNeighborParking, friendships, routeRows, endpointFriendVisits] = await Promise.all([
    fetchStampWithRecentStampings(accessToken, stampId, currentUserId, effectiveGroupUserIds),
    fetchStampPhotos(stampId, accessToken),
    optionalPart(fetchGuidFilteredCollection<NeighborStampRow>(accessToken, 'NeighborsStampStamp', 'ID', stampId, {
      orderBy: 'distanceKm asc',
      top: 3,
      expand: {
        neighborStamp: {
          select: NEIGHBOR_STAMP_SELECT_FIELDS,
        },
      },
    })),
    optionalPart(fetchGuidFilteredCollection<NeighborParkingRow>(accessToken, 'NeighborsStampParking', 'ID', stampId, {
      orderBy: 'distanceKm asc',
      top: 3,
      expand: {
        neighborParking: {
          select: ['ID', 'name'],
        },
      },
    })),
    prefetchedFriends !== undefined
      ? Promise.resolve(prefetchedFriends)
      : fetchCollection<MyFriend>(accessToken, 'MyFriends', {
          select: ['ID', 'name', 'picture', 'status'],
        }),
    fetchTravelTimeRows(accessToken, stampId),
    prefetchedFriends?.length === 0
      ? Promise.resolve([] as StampFriendVisitRow[])
      : optionalPart(fetchStampFriendVisits(accessToken, stampId).catch((error) => {
          // Undefined: an older backend without the action, read below instead.
          if (isUnsupportedByServer(error)) return undefined;
          throw error;
        })),
  ]);
  const stamp: Stampbox = { ...stampRow, photos };
  const friends = friendships.filter((friend) => friend.status === 'accepted');

  const neighborStampRows = loadedNeighborStamps ?? [];
  const neighborParkingRows = loadedNeighborParking ?? [];
  const unavailable: UnavailableDetailPart[] = [
    ...(loadedNeighborStamps ? [] : ['nearbyStamps' as const]),
    ...(loadedNeighborParking ? [] : ['nearbyParking' as const]),
  ];

  const expandedStampById = new Map(
    neighborStampRows
      .map((neighbor) => neighbor.neighborStamp)
      .filter(
        (neighborStamp): neighborStamp is NonNullable<NeighborStampRow['neighborStamp']> =>
          Boolean(neighborStamp?.ID)
      )
      .map((neighborStamp) => [safeNormalizedText(neighborStamp.ID), neighborStamp])
  );
  const expandedParkingById = new Map(
    neighborParkingRows
      .map((neighbor) => neighbor.neighborParking)
      .filter(
        (neighborParking): neighborParking is NonNullable<NeighborParkingRow['neighborParking']> =>
          Boolean(neighborParking?.ID)
      )
      .map((neighborParking) => [safeNormalizedText(neighborParking.ID), neighborParking])
  );
  const missingNeighborStampIds = neighborStampRows
    .map((neighbor) => neighbor.NeighborsID)
    .filter((neighborId) => !expandedStampById.has(safeNormalizedText(neighborId)));
  const missingNeighborParkingIds = neighborParkingRows
    .map((neighbor) => neighbor.NeighborsID)
    .filter((neighborId) => !expandedParkingById.has(safeNormalizedText(neighborId)));

  const routeMetricsByNeighbor = resolveRouteMetricsByTargets(
    routeRows,
    [...neighborStampRows, ...neighborParkingRows].map((neighbor) => ({
      toPoiId: neighbor.NeighborsID,
      fallbackDistanceKm: typeof neighbor.distanceKm === 'number' ? neighbor.distanceKm : null,
    }))
  );
  const [missingRelatedStamps, missingRelatedParkingSpots] =
    await Promise.all([
      // Without the names the neighbours still appear with number, distance and link.
      optionalPart(fetchGuidEntitiesByIds<Stampbox>(
        accessToken,
        'Stampboxes',
        'ID',
        missingNeighborStampIds,
        {
          select: NEIGHBOR_STAMP_SELECT_FIELDS,
        }
      )),
      optionalPart(fetchGuidEntitiesByIds<ParkingSpot>(
        accessToken,
        'ParkingSpots',
        'ID',
        missingNeighborParkingIds,
        {
          select: ['ID', 'name'],
        }
      )),
    ]);
  const relatedStampById = new Map([...expandedStampById.entries()]);
  for (const relatedStamp of missingRelatedStamps ?? []) {
    relatedStampById.set(safeNormalizedText(relatedStamp.ID), relatedStamp);
  }
  const relatedParkingById = new Map([...expandedParkingById.entries()]);
  for (const relatedParkingSpot of missingRelatedParkingSpots ?? []) {
    relatedParkingById.set(safeNormalizedText(relatedParkingSpot.ID), relatedParkingSpot);
  }

  const nearbyStamps = neighborStampRows
    .map((neighbor) => {
      const neighborKey = safeNormalizedText(neighbor.NeighborsID);
      const relatedStamp = relatedStampById.get(neighborKey);
      const routeMetrics =
        routeMetricsByNeighbor.get(neighborKey) ??
        createFallbackRouteMetrics(
          typeof neighbor.distanceKm === 'number' && Number.isFinite(neighbor.distanceKm)
            ? neighbor.distanceKm
            : null
        );

      return {
        ID: relatedStamp?.ID || neighbor.NeighborsID,
        number: relatedStamp?.number || neighbor.NeighborsNumber,
        name: relatedStamp?.name || `${neighbor.NeighborsNumber || ''}`.trim(),
        heroImageUrl: relatedStamp?.heroImageUrl || relatedStamp?.image,
        imageCaption: relatedStamp?.imageCaption,
        activeNotices: relatedStamp?.activeNotices,
        distanceKm: routeMetrics.distanceKm,
        durationMinutes: routeMetrics.durationMinutes,
        elevationGainMeters: routeMetrics.elevationGainMeters,
        elevationLossMeters: routeMetrics.elevationLossMeters,
        isStraightLine: routeMetrics.isStraightLine,
        source: routeMetrics.source,
      };
    })
    .filter((item) => item.ID !== stamp.ID);

  const nearbyParking = neighborParkingRows.map((neighbor) => {
    const neighborKey = safeNormalizedText(neighbor.NeighborsID);
    const relatedParking = relatedParkingById.get(neighborKey);
    const routeMetrics =
      routeMetricsByNeighbor.get(neighborKey) ??
      createFallbackRouteMetrics(
        typeof neighbor.distanceKm === 'number' && Number.isFinite(neighbor.distanceKm)
          ? neighbor.distanceKm
          : null
      );

    return {
      ID: relatedParking?.ID || neighbor.NeighborsID,
      name: relatedParking?.name || 'Parkplatz',
      distanceKm: routeMetrics.distanceKm,
      durationMinutes: routeMetrics.durationMinutes,
      elevationGainMeters: routeMetrics.elevationGainMeters,
      elevationLossMeters: routeMetrics.elevationLossMeters,
      isStraightLine: routeMetrics.isStraightLine,
      source: routeMetrics.source,
    };
  });

  const friendMap = new Map(friends.map((friend) => [friend.ID, friend]));
  const myVisits = stampings.filter((stamping) => stamping.createdBy === currentUserId);
  const latestFriendStampings = new Map<string, Stamping>();

  for (const stamping of stampings) {
    if (!stamping.createdBy || stamping.createdBy === currentUserId || !friendMap.has(stamping.createdBy)) {
      continue;
    }

    const current = latestFriendStampings.get(stamping.createdBy);
    const nextTimestamp = getVisitTimestamp(stamping);
    const currentTimestamp = current ? getVisitTimestamp(current) : undefined;

    if (
      !current ||
      new Date(nextTimestamp || 0).getTime() > new Date(currentTimestamp || 0).getTime()
    ) {
      latestFriendStampings.set(stamping.createdBy, stamping);
    }
  }

  const friendIds = friends.map((friend) => friend.ID);

  for (const visit of endpointFriendVisits ?? []) {
    if (!visit?.friendId || !friendMap.has(visit.friendId)) {
      continue;
    }

    const incomingStamping = {
      ID: visit.stampingId || `group-${stampId}-${visit.friendId}`,
      createdBy: visit.friendId,
      stamp_ID: stampId,
      visitedAt: visit.visitedAt || undefined,
      createdAt: visit.createdAt || visit.timestamp || undefined,
    } satisfies Stamping;

    const current = latestFriendStampings.get(visit.friendId);
    const nextTimestamp = getVisitTimestamp(incomingStamping);
    const currentTimestamp = current ? getVisitTimestamp(current) : undefined;
    if (
      !current ||
      new Date(nextTimestamp || 0).getTime() > new Date(currentTimestamp || 0).getTime()
    ) {
      latestFriendStampings.set(visit.friendId, incomingStamping);
    }
  }

  const unresolvedFriendIds = friendIds.filter((friendId) => !latestFriendStampings.has(friendId));
  // A successful answer covers all friends; whoever is missing there has no visit.
  let friendVisitsFailed = endpointFriendVisits === null;
  if (endpointFriendVisits === undefined && unresolvedFriendIds.length > 0) {
    const fallbackStampings = await optionalPart(fetchLatestStampingsForStampAndUsers(
      accessToken,
      stampId,
      unresolvedFriendIds
    ));
    friendVisitsFailed = fallbackStampings === null;
    for (const [friendId, stamping] of fallbackStampings ?? []) {
      latestFriendStampings.set(friendId, stamping);
    }
  }

  if (friendVisitsFailed) unavailable.push('friendVisits');

  const friendVisits = Array.from(latestFriendStampings.entries())
    .map(([friendId, stamping]) => {
      const friend = friendMap.get(friendId);

      return {
        id: stamping.ID,
        name: friend?.name || friendId || 'Freund',
        picture: friend?.picture,
        createdAt: getVisitTimestamp(stamping),
      };
    })
    .sort(
      (left, right) =>
        new Date(right.createdAt || 0).getTime() - new Date(left.createdAt || 0).getTime()
    );

  return {
    stamp,
    nearbyStamps,
    nearbyParking,
    friendVisits,
    myVisits,
    myNote,
    ...(unavailable.length ? { unavailable } : {}),
  } satisfies StampDetailData;
}

export async function fetchParkingDetail(accessToken: string, parkingId: string) {
  const [parking, routeRows, loadedNeighborStamps, loadedNeighborParking] = await Promise.all([
    fetchEntityById<ParkingSpot>(accessToken, 'ParkingSpots', parkingId, [
      ['$select', 'ID,name,description,image,latitude,longitude'],
    ]),
    fetchTravelTimeRows(accessToken, parkingId),
    optionalPart(fetchGuidFilteredCollection<NeighborStampRow>(accessToken, 'NeighborsParkingStamp', 'ID', parkingId, {
      orderBy: 'distanceKm asc',
      top: 3,
      expand: {
        neighborStamp: {
          select: NEIGHBOR_STAMP_SELECT_FIELDS,
        },
      },
    })),
    optionalPart(fetchGuidFilteredCollection<NeighborParkingRow>(
      accessToken,
      'NeighborsParkingParking',
      'ID',
      parkingId,
      {
        orderBy: 'distanceKm asc',
        top: 3,
        expand: {
          neighborParking: {
            select: ['ID', 'name'],
          },
        },
      }
    )),
  ]);

  const neighborStampRows = loadedNeighborStamps ?? [];
  const neighborParkingRows = loadedNeighborParking ?? [];
  const unavailable: UnavailableDetailPart[] = [
    ...(loadedNeighborStamps ? [] : ['nearbyStamps' as const]),
    ...(loadedNeighborParking ? [] : ['nearbyParking' as const]),
  ];

  const expandedStampById = new Map(
    neighborStampRows
      .map((neighbor) => neighbor.neighborStamp)
      .filter(
        (neighborStamp): neighborStamp is NonNullable<NeighborStampRow['neighborStamp']> =>
          Boolean(neighborStamp?.ID)
      )
      .map((neighborStamp) => [safeNormalizedText(neighborStamp.ID), neighborStamp])
  );
  const expandedParkingById = new Map(
    neighborParkingRows
      .map((neighbor) => neighbor.neighborParking)
      .filter(
        (neighborParking): neighborParking is NonNullable<NeighborParkingRow['neighborParking']> =>
          Boolean(neighborParking?.ID)
      )
      .map((neighborParking) => [safeNormalizedText(neighborParking.ID), neighborParking])
  );
  const missingNeighborStampIds = neighborStampRows
    .map((neighbor) => neighbor.NeighborsID)
    .filter((neighborId) => !expandedStampById.has(safeNormalizedText(neighborId)));
  const missingNeighborParkingIds = neighborParkingRows
    .map((neighbor) => neighbor.NeighborsID)
    .filter((neighborId) => !expandedParkingById.has(safeNormalizedText(neighborId)));

  const routeMetricsByNeighbor = resolveRouteMetricsByTargets(
    routeRows,
    [...neighborStampRows, ...neighborParkingRows].map((neighbor) => ({
      toPoiId: neighbor.NeighborsID,
      fallbackDistanceKm: typeof neighbor.distanceKm === 'number' ? neighbor.distanceKm : null,
    }))
  );
  const [missingRelatedStamps, missingRelatedParkingSpots] =
    await Promise.all([
      // Without the names the neighbours still appear with number, distance and link.
      optionalPart(fetchGuidEntitiesByIds<Stampbox>(
        accessToken,
        'Stampboxes',
        'ID',
        missingNeighborStampIds,
        {
          select: NEIGHBOR_STAMP_SELECT_FIELDS,
        }
      )),
      optionalPart(fetchGuidEntitiesByIds<ParkingSpot>(
        accessToken,
        'ParkingSpots',
        'ID',
        missingNeighborParkingIds,
        {
          select: ['ID', 'name'],
        }
      )),
    ]);
  const relatedStampById = new Map([...expandedStampById.entries()]);
  for (const relatedStamp of missingRelatedStamps ?? []) {
    relatedStampById.set(safeNormalizedText(relatedStamp.ID), relatedStamp);
  }
  const relatedParkingById = new Map([...expandedParkingById.entries()]);
  for (const relatedParkingSpot of missingRelatedParkingSpots ?? []) {
    relatedParkingById.set(safeNormalizedText(relatedParkingSpot.ID), relatedParkingSpot);
  }

  const nearbyStamps = neighborStampRows.map((neighbor) => {
    const neighborKey = safeNormalizedText(neighbor.NeighborsID);
    const relatedStamp = relatedStampById.get(neighborKey);
    const routeMetrics =
      routeMetricsByNeighbor.get(neighborKey) ??
      createFallbackRouteMetrics(
        typeof neighbor.distanceKm === 'number' && Number.isFinite(neighbor.distanceKm)
          ? neighbor.distanceKm
          : null
      );

    return {
      ID: relatedStamp?.ID || neighbor.NeighborsID,
      number: relatedStamp?.number || neighbor.NeighborsNumber,
      name:
        relatedStamp?.name ||
        (neighbor.NeighborsNumber ? `Stempel ${neighbor.NeighborsNumber}` : 'Stempelstelle'),
      heroImageUrl: relatedStamp?.heroImageUrl || relatedStamp?.image,
      imageCaption: relatedStamp?.imageCaption,
      activeNotices: relatedStamp?.activeNotices,
      distanceKm: routeMetrics.distanceKm,
      durationMinutes: routeMetrics.durationMinutes,
      elevationGainMeters: routeMetrics.elevationGainMeters,
      elevationLossMeters: routeMetrics.elevationLossMeters,
      isStraightLine: routeMetrics.isStraightLine,
      source: routeMetrics.source,
    };
  });

  const nearbyParking = neighborParkingRows
    .map((neighbor) => {
      const neighborKey = safeNormalizedText(neighbor.NeighborsID);
      const relatedParking = relatedParkingById.get(neighborKey);
      const routeMetrics =
        routeMetricsByNeighbor.get(neighborKey) ??
        createFallbackRouteMetrics(
          typeof neighbor.distanceKm === 'number' && Number.isFinite(neighbor.distanceKm)
            ? neighbor.distanceKm
            : null
        );

      return {
        ID: relatedParking?.ID || neighbor.NeighborsID,
        name: relatedParking?.name || 'Parkplatz',
        distanceKm: routeMetrics.distanceKm,
        durationMinutes: routeMetrics.durationMinutes,
        elevationGainMeters: routeMetrics.elevationGainMeters,
        elevationLossMeters: routeMetrics.elevationLossMeters,
        isStraightLine: routeMetrics.isStraightLine,
        source: routeMetrics.source,
      };
    })
    .filter((item) => item.ID !== parking.ID);

  return {
    parking,
    nearbyStamps,
    nearbyParking,
    ...(unavailable.length ? { unavailable } : {}),
  } satisfies ParkingDetailData;
}

export async function fetchRouteToStampFromPosition(
  accessToken: string,
  payload: {
    stampId: string;
    latitude: number;
    longitude: number;
  }
) {
  const response = await mutateOData<unknown>(accessToken, buildUrl('getRouteToStampFromPosition'), {
    method: 'POST',
    body: JSON.stringify({
      stampId: safeTrim(payload.stampId),
      latitude: payload.latitude,
      longitude: payload.longitude,
    }),
  });

  const parsed = parseODataFunctionResult<unknown>(response, 'getRouteToStampFromPosition');
  const result = parsed as Partial<RouteToStampFromPositionData> | null;

  if (result?.isStraightLine === true) {
    // The backend estimates the walking time (older ones also elevation) along the straight line; neither is a real walk.
    return {
      distanceMeters: Number(result.distanceMeters) || 0,
      durationSeconds: null,
      elevationGainMeters: null,
      elevationLossMeters: null,
      isStraightLine: true,
    } satisfies RouteToStampFromPositionData;
  }

  return {
    distanceMeters: Number(result?.distanceMeters) || 0,
    durationSeconds: Number(result?.durationSeconds) || 0,
    // Unknown elevation stays null, so it is not shown as a measured 0 m.
    elevationGainMeters: toFiniteNumber(result?.elevationGainMeters),
    elevationLossMeters: toFiniteNumber(result?.elevationLossMeters),
    ...(result?.isStraightLine === false && { isStraightLine: false }),
    ...routeSource(result?.source),
  } satisfies RouteToStampFromPositionData;
}

const PROFILE_VISIT_LIMIT = 250;

async function collectorSinceYear(accessToken: string, userId: string, visits: Stamping[]) {
  let candidates = visits;
  if (visits.length >= PROFILE_VISIT_LIMIT) {
    // The timeline only has the newest visits. Legacy entries use createdAt.
    const owner = buildStringEqualsFilter('createdBy', userId);
    const oldest = (field: 'visitedAt' | 'createdAt') =>
      fetchCollection<Stamping>(accessToken, 'Stampings', {
        select: ['ID', 'visitedAt', 'createdAt'],
        filter: owner + (field === 'visitedAt' ? ' and visitedAt ne null' : ' and visitedAt eq null'),
        orderBy: field + ' asc',
        top: 1,
      });
    try {
      candidates = (await Promise.all([oldest('visitedAt'), oldest('createdAt')])).flat();
    } catch {
      // A missing subtitle should not prevent loading the profile.
      return null;
    }
  }
  const times = candidates.map(visit => Date.parse(getVisitTimestamp(visit) ?? '')).filter(Number.isFinite);
  return times.length ? new Date(Math.min(...times)).getFullYear() : null;
}

export async function fetchProfileOverview(
  accessToken: string,
  currentUserId?: string,
  prefetchedCurrentUser?: {
    id: string;
    name?: string;
    picture?: string;
  } | null,
  prefetchedStamps?: Stampbox[],
  prefetchedFriends?: FriendsOverviewData
) {
  const currentUser = prefetchedCurrentUser?.id
    ? { ID: prefetchedCurrentUser.id, name: prefetchedCurrentUser.name, picture: prefetchedCurrentUser.picture } satisfies User
    : await fetchCurrentUserRecord(accessToken);
  const resolvedCurrentUserId = safeTrim(currentUserId || currentUser.ID);
  const matchingFriends = prefetchedFriends?.currentUserId === resolvedCurrentUserId
    ? prefetchedFriends : undefined;
  const [stamps, stampings, friendships] = await Promise.all([
    prefetchedStamps
      ? Promise.resolve(prefetchedStamps)
      : fetchStampboxes(accessToken, 'validToday', resolvedCurrentUserId ? [resolvedCurrentUserId] : undefined),
    resolvedCurrentUserId
      ? fetchCollection<Stamping>(accessToken, 'Stampings', {
          select: ['ID', 'visitedAt', 'createdAt', 'stamp_ID'],
          filter: buildStringEqualsFilter('createdBy', resolvedCurrentUserId),
          orderBy: 'visitedAt desc,createdAt desc',
          top: PROFILE_VISIT_LIMIT,
        })
      : Promise.resolve([] as Stamping[]),
    matchingFriends ? Promise.resolve([] as MyFriend[]) : fetchCollection<MyFriend>(accessToken, 'MyFriends', {
      select: ['ID', 'name', 'picture', 'status'],
    }),
  ]);
  const friends = friendships.filter((friend) => friend.status === 'accepted');

  const stampMap = new Map(stamps.map((stamp) => [stamp.ID, stamp]));
  const myStampings = stampings;
  const sortedVisits = myStampings
    .slice()
    .sort((left, right) => {
      const leftTime = getVisitTimestamp(left);
      const rightTime = getVisitTimestamp(right);
      return new Date(rightTime || 0).getTime() - new Date(leftTime || 0).getTime();
    });
  const timelineVisits = sortedVisits.slice(0, PROFILE_VISIT_LIMIT).map((visit) => {
    const stamp = visit.stamp_ID ? stampMap.get(visit.stamp_ID) : undefined;
    return {
      id: visit.ID,
      stampId: visit.stamp_ID || '',
      stampNumber: stamp?.number,
      stampName: stamp?.name || 'Stempelstelle',
      visitedAt: getVisitTimestamp(visit),
      heroImageUrl: stamp?.heroImageUrl || stamp?.image,
    };
  });
  const latestVisits = timelineVisits.slice(0, 3);

  const { visited: visitedCount, total: totalCount } = regularStampCounts(stamps);
  const { openCount, completionPercent } = progressFromCounts(visitedCount, totalCount);
  const mappedFriends = matchingFriends?.friends ?? await buildFriendProgress(accessToken, friends, totalCount);
  const featuredFriend = mappedFriends[0]
    ? {
        id: mappedFriends[0].id,
        name: mappedFriends[0].name,
        picture: mappedFriends[0].picture,
        visitedCount: mappedFriends[0].visitedCount,
        completionPercent: mappedFriends[0].completionPercent,
      }
    : null;
  return {
    name: currentUser.name || currentUser.ID,
    picture: currentUser.picture,
    visitedCount,
    totalCount,
    openCount,
    completionPercent,
    friendCount: mappedFriends.length,
    collectorSinceYear: await collectorSinceYear(accessToken, resolvedCurrentUserId, sortedVisits),
    latestVisits,
    stampings: timelineVisits,
    featuredFriend,
    friends: mappedFriends,
    stamps,
    achievements: [
      {
        id: 'forest-runner',
        label: 'Waldläufer',
        value: `${visitedCount} Stempel`,
      },
      {
        id: 'early-starter',
        label: 'Frühstarter',
        value: `${myStampings.length} Besuche`,
      },
    ],
  } satisfies ProfileOverviewData;
}

export async function fetchUserProfileOverview(
  accessToken: string,
  targetUserId: string,
  currentUserId?: string,
  prefetchedStamps?: Stampbox[],
  prefetchedFriends?: FriendsOverviewData
) {
  const [targetUser, currentUser] = await Promise.all([
    fetchStringEntityById<User>(accessToken, 'Users', 'ID', targetUserId, [['$select', 'ID,name,picture,isFriend']]),
    currentUserId
      ? Promise.resolve({ ID: currentUserId } satisfies User)
      : fetchCurrentUserRecord(accessToken),
  ]);

  if (currentUser.ID === targetUser.ID) {
    return {
      userId: targetUser.ID,
      name: targetUser.name || targetUser.ID,
      picture: targetUser.picture,
      relationship: 'self',
      friendshipId: null,
      pendingRequestId: null,
      isAllowedToStampForMe: false,
      visitedCount: 0,
      completionPercent: 0,
      sharedVisitedCount: 0,
      collectorSinceYear: null,
      latestVisits: [],
      stampings: [],
      friends: [],
      achievements: [],
      stampBuckets: { shared: 0, friendOnly: 0, meOnly: 0, neither: 0 },
      stampComparisons: [],
    } satisfies UserProfileOverviewData;
  }

  const matchingFriends =
    prefetchedFriends?.currentUserId === currentUser.ID ? prefetchedFriends : undefined;

  const hasReusablePrefetchedStamps = Boolean(prefetchedStamps && prefetchedStamps.length > 0);
  const [stamps, targetStampings, friendships, pendingRequests, visibleFriends] =
    await Promise.all([
      hasReusablePrefetchedStamps
        ? fetchComparisonStampVisits(accessToken, [currentUser.ID, targetUserId]).then(
            (visitRows) =>
              mergeComparisonStampVisits(prefetchedStamps!, visitRows) ??
              fetchStampboxes(accessToken, 'default', [currentUser.ID, targetUserId])
          )
        : fetchStampboxes(accessToken, 'default', [currentUser.ID, targetUserId]),
      fetchCollection<Stamping>(accessToken, 'Stampings', {
        select: ['ID', 'visitedAt', 'createdAt', 'createdBy', 'stamp_ID'],
        filter: buildStringEqualsFilter('createdBy', targetUserId),
        orderBy: 'visitedAt desc,createdAt desc',
        top: PROFILE_VISIT_LIMIT,
      }),
      matchingFriends
        ? Promise.resolve([] as MyFriend[])
        : fetchCollection<MyFriend>(accessToken, 'MyFriends', {
            select: [
              'ID',
              'name',
              'picture',
              'FriendshipID',
              'status',
              'isAllowedToStampForMe',
              'isAllowedToStampForFriend',
            ],
          }),
      matchingFriends
        ? Promise.resolve([] as PendingFriendshipRequest[])
        : fetchCollection<PendingFriendshipRequest>(accessToken, 'PendingFriendshipRequests', {
            select: ['ID', 'fromUser_ID', 'toUser_ID', 'outgoingFriendship_ID'],
            expand: {
              fromUser: { select: ['ID', 'name', 'picture'] },
              toUser: { select: ['ID', 'name', 'picture'] },
            },
          }),
      fetchUserFriends(accessToken, targetUserId),
    ]);

  let relationship: FriendshipRelationshipState;
  let friendshipId: string | null;
  let pendingRequestId: string | null;
  let isAllowedToStampForMe = false;

  if (matchingFriends) {
    const acceptedFriend = matchingFriends.friends.find((friend) => friend.id === targetUser.ID);
    const incomingPending = matchingFriends.incomingRequests.find(
      (request) => request.userId === targetUser.ID
    );
    const outgoingPending = matchingFriends.outgoingRequests.find(
      (request) => request.userId === targetUser.ID
    );
    relationship = acceptedFriend
      ? 'friend'
      : incomingPending
        ? 'incoming_request'
        : outgoingPending
          ? 'outgoing_request'
          : 'not_connected';
    friendshipId = acceptedFriend?.friendshipId || outgoingPending?.friendshipId || null;
    pendingRequestId = incomingPending?.pendingRequestId || incomingPending?.id || null;
    isAllowedToStampForMe = Boolean(acceptedFriend?.isAllowedToStampForMe);
  } else {
    const friendMatch = friendships.find(
      (friend) => friend.ID === targetUser.ID && friend.status === 'accepted'
    );
    const outgoingPendingMatch = friendships.find(
      (friend) => friend.ID === targetUser.ID && friend.status === 'pending'
    );
    const incomingPendingMatch = pendingRequests.find(
      (request) => request.fromUser_ID === currentUser.ID && request.toUser_ID === targetUser.ID
    );
    relationship = friendMatch
      ? 'friend'
      : incomingPendingMatch
        ? 'incoming_request'
        : outgoingPendingMatch
          ? 'outgoing_request'
          : 'not_connected';
    friendshipId = friendMatch?.FriendshipID || outgoingPendingMatch?.FriendshipID || null;
    pendingRequestId = incomingPendingMatch?.ID || null;
    isAllowedToStampForMe = Boolean(friendMatch?.isAllowedToStampForMe);
  }

  const stampMap = new Map(stamps.map((stamp) => [stamp.ID, stamp]));
  const stampComparisons = stamps.map((stamp) => ({
    stamp,
    meVisited: !!stamp.hasVisited,
    userVisited: stampContainsUser(stamp, targetUser),
  }));
  const { visitedCount: targetVisitedCount, sharedVisitedCount, totalCount, completionPercent, stampBuckets } =
    comparisonProgress(stampComparisons);
  const sortedTargetStampings = targetStampings
    .slice()
    .sort(
      (left, right) =>
        new Date(getVisitTimestamp(right) || 0).getTime() -
        new Date(getVisitTimestamp(left) || 0).getTime()
    );
  const stampings = sortedTargetStampings.slice(0, PROFILE_VISIT_LIMIT).map((visit) => {
    const stamp = visit.stamp_ID ? stampMap.get(visit.stamp_ID) : undefined;
    return {
      id: visit.ID,
      stampId: visit.stamp_ID || '',
      stampNumber: stamp?.number,
      stampName: stamp?.name || 'Stempelstelle',
      visitedAt: getVisitTimestamp(visit),
      heroImageUrl: stamp?.heroImageUrl || stamp?.image,
    };
  });
  const latestVisitsFromStampings = stampings.slice(0, 3);
  const fallbackLatestVisits =
    latestVisitsFromStampings.length > 0
      ? latestVisitsFromStampings
      : stamps
          .filter((stamp) => stampContainsUser(stamp, targetUser))
          .slice(0, 3)
          .map((stamp) => ({
            id: `fallback-${stamp.ID}`,
            stampId: stamp.ID,
            stampNumber: stamp.number,
            stampName: stamp.name || 'Stempelstelle',
            visitedAt: undefined,
            heroImageUrl: stamp.heroImageUrl || stamp.image,
          }));
  const latestVisits = await enrichLatestVisitsWithFriendVisitDates(
    accessToken,
    targetUser.ID,
    fallbackLatestVisits
  );

  const mappedVisibleFriends = await buildFriendProgress(
    accessToken,
    visibleFriends.map((friend) => ({
      ID: friend.ID,
      name: friend.name,
      picture: friend.picture,
    })),
    totalCount
  );

  return {
    userId: targetUser.ID,
    name: targetUser.name || targetUser.ID,
    picture: targetUser.picture,
    relationship,
    friendshipId,
    pendingRequestId,
    isAllowedToStampForMe,
    visitedCount: targetVisitedCount,
    completionPercent,
    sharedVisitedCount,
    collectorSinceYear: await collectorSinceYear(accessToken, targetUserId, sortedTargetStampings),
    latestVisits,
    stampings,
    friends: mappedVisibleFriends,
    achievements: [
      {
        id: 'forest-runner',
        label: 'Waldläufer',
        value: `${targetVisitedCount} Stempel`,
      },
      {
        id: 'shared-hikes',
        label: 'Gemeinsam',
        value: `${sharedVisitedCount} zusammen`,
      },
    ],
    stampBuckets,
    stampComparisons,
  } satisfies UserProfileOverviewData;
}

/** With `requireProgress` a failed progress request rejects, so that a saved overview is not replaced by a poorer one. */
export async function fetchFriendsOverview(accessToken: string, currentUserId?: string, requireProgress = false) {
  const [friendships, pendingRequests] = await Promise.all([
    fetchCollection<MyFriend>(accessToken, 'MyFriends', {
      select: [
        'ID',
        'name',
        'picture',
        'FriendshipID',
        'status',
        'isAllowedToStampForMe',
        'isAllowedToStampForFriend',
      ],
    }),
    fetchCollection<PendingFriendshipRequest>(accessToken, 'PendingFriendshipRequests', {
      select: ['ID', 'fromUser_ID', 'toUser_ID', 'outgoingFriendship_ID'],
      expand: {
        fromUser: { select: ['ID', 'name', 'picture'] },
        toUser: { select: ['ID', 'name', 'picture'] },
      },
    }),
  ]);

  const acceptedFriendships = friendships.filter((friend) => friend.status === 'accepted');
  const pendingSentFriendships = friendships.filter((friend) => friend.status === 'pending');
  const friendProgress = await buildFriendProgress(accessToken, acceptedFriendships, undefined, requireProgress);
  const acceptedFriendshipByUserId = new Map(
    acceptedFriendships.map((friendship) => [friendship.ID, friendship])
  );
  const mappedFriends = friendProgress.map((friend) => {
    const friendship = acceptedFriendshipByUserId.get(friend.id);
    return {
      ...friend,
      friendshipId: safeTrim(friendship?.FriendshipID),
      isAllowedToStampForMe: normalizeBoolean(friendship?.isAllowedToStampForMe) ?? false,
      isAllowedToStampForFriend:
        normalizeBoolean(friendship?.isAllowedToStampForFriend) ?? false,
    };
  });

  const resolvedCurrentUserId = currentUserId || (await fetchCurrentUserRecord(accessToken)).ID;
  const incomingRequests = pendingRequests
    .filter((request) => request.fromUser_ID === resolvedCurrentUserId)
    .map((request) => ({
      id: request.ID,
      pendingRequestId: request.ID,
      userId: request.toUser_ID || request.toUser?.ID || request.ID,
      name: request.toUser?.name || 'Unbekannter Nutzer',
      picture: request.toUser?.picture,
    }))
    .sort((left, right) => left.name.localeCompare(right.name));

  const outgoingRequests = pendingSentFriendships
    .map((friendship) => ({
      id: friendship.FriendshipID || friendship.ID,
      friendshipId: friendship.FriendshipID || friendship.ID,
      userId: friendship.ID,
      name: friendship.name || friendship.ID,
      picture: friendship.picture,
    }))
    .sort((left, right) => left.name.localeCompare(right.name));

  return {
    currentUserId: resolvedCurrentUserId,
    friendCount: mappedFriends.length,
    incomingRequestCount: incomingRequests.length,
    outgoingRequestCount: outgoingRequests.length,
    friends: mappedFriends,
    incomingRequests,
    outgoingRequests,
  } satisfies FriendsOverviewData;
}

export async function acceptPendingFriendshipRequest(accessToken: string, pendingRequestId: string) {
  return mutateOData<string>(accessToken, buildUrl('acceptPendingFriendshipRequest'), {
    method: 'POST',
    body: JSON.stringify({
      FriendshipID: pendingRequestId,
    }),
  });
}

export async function searchPlacesByName(
  accessToken: string,
  payload: {
    query: string;
    latitude?: number;
    longitude?: number;
    limit?: number;
  }
) {
  const query = payload.query.trim();
  if (!query) {
    return [] as PlaceSearchResult[];
  }

  const response = await mutateOData<unknown>(accessToken, buildUrl('searchPlacesByName'), {
    method: 'POST',
    body: JSON.stringify({
      query,
      latitude: payload.latitude,
      longitude: payload.longitude,
      limit: payload.limit,
    }),
  });
  const parsed = parseODataFunctionResult<{ value: PlaceSearchResult[] }>(response, 'searchPlacesByName').value;
  if (!Array.isArray(parsed)) {
    return [] as PlaceSearchResult[];
  }

  return parsed
    .map((row) => normalizePlaceSearchResultRow(row))
    .filter((row): row is PlaceSearchResult => Boolean(row));
}

export async function searchUsers(accessToken: string, rawQuery: string) {
  const query = rawQuery.trim();
  if (!query) {
    return [] as SearchUserResult[];
  }

  const normalizedQuery = query.toLowerCase();
  const escapedNormalizedQuery = escapeODataString(normalizedQuery);
  const escapedQuery = escapeODataString(query);
  const filters = [
    `contains(tolower(name),'${escapedNormalizedQuery}') or startswith(tolower(name),'${escapedNormalizedQuery}') or contains(tolower(ID),'${escapedNormalizedQuery}')`,
    `contains(name,'${escapedQuery}') or startswith(name,'${escapedQuery}')`,
  ];

  for (const filter of filters) {
    try {
      const users = await fetchCollection<User>(accessToken, 'Users', {
        select: ['ID', 'name', 'picture', 'isFriend'],
        filter,
        top: 12,
      });

      return attachUserProgress(
        accessToken,
        users.map((user) => ({
          id: user.ID,
          name: user.name || user.ID,
          picture: user.picture,
          isFriend: !!user.isFriend,
        }))
      );
    } catch (error) {
      if (!isUnsupportedByServer(error)) throw error;
    }
  }

  const users = await fetchCollection<User>(accessToken, 'Users', {
    select: ['ID', 'name', 'picture', 'isFriend'],
    top: 50,
  });

  return attachUserProgress(
    accessToken,
    users
      .filter((user) => {
        const name = (user.name || '').toLowerCase();
        const id = user.ID.toLowerCase();
        return name.includes(normalizedQuery) || id.includes(normalizedQuery);
      })
      .slice(0, 12)
      .map((user) => ({
        id: user.ID,
        name: user.name || user.ID,
        picture: user.picture,
        isFriend: !!user.isFriend,
      }))
  );
}

export async function createStampbox(accessToken: string, payload: AdminStampboxMutationInput) {
  const normalizedPayload = normalizeAdminStampboxCreatePayload(payload);

  return mutateOData<Stampbox>(accessToken, buildUrl('Stampboxes'), {
    method: 'POST',
    body: JSON.stringify(normalizedPayload),
  });
}

export async function updateStampbox(
  accessToken: string,
  stampId: string,
  payload: Partial<AdminStampboxMutationInput>
) {
  const normalizedStampId = safeTrim(stampId);
  if (!normalizedStampId) {
    throw new Error('Stampbox ID is required.');
  }

  const normalizedPayload = normalizeAdminStampboxUpdatePayload(payload);

  return mutateOData<Stampbox>(accessToken, buildUrl(`Stampboxes(${normalizedStampId})`), {
    method: 'PATCH',
    body: JSON.stringify(normalizedPayload),
  });
}

export async function createParkingSpot(accessToken: string, payload: AdminParkingSpotMutationInput) {
  const normalizedPayload = normalizeAdminParkingSpotCreatePayload(payload);

  return mutateOData<ParkingSpot>(accessToken, buildUrl('ParkingSpots'), {
    method: 'POST',
    body: JSON.stringify(normalizedPayload),
  });
}

export async function updateParkingSpot(
  accessToken: string,
  parkingSpotId: string,
  payload: Partial<AdminParkingSpotMutationInput>
) {
  const normalizedParkingSpotId = safeTrim(parkingSpotId);
  if (!normalizedParkingSpotId) {
    throw new Error('Parking spot ID is required.');
  }

  const normalizedPayload = normalizeAdminParkingSpotUpdatePayload(payload);

  return mutateOData<ParkingSpot>(accessToken, buildUrl(`ParkingSpots(${normalizedParkingSpotId})`), {
    method: 'PATCH',
    body: JSON.stringify(normalizedPayload),
  });
}

export async function deleteSpotWithRoutes(accessToken: string, spotId: string) {
  const normalizedSpotId = safeTrim(spotId);
  if (!normalizedSpotId) {
    throw new Error('Spot ID is required.');
  }

  const payload = await mutateOData<unknown>(accessToken, buildUrl('DeleteSpotWithRoutes'), {
    method: 'POST',
    body: JSON.stringify({
      SpotId: normalizedSpotId,
    }),
  });

  return parseActionStringResult(payload);
}

export async function getMissingTravelTimesCount(accessToken: string, n?: number) {
  const payload = await fetchOData<unknown>(
    accessToken,
    buildUrl('getMissingTravelTimesCount', typeof n === 'number' ? [['n', n]] : undefined)
  );

  const parsed = parseODataFunctionResult<unknown>(payload, 'getMissingTravelTimesCount');
  return unwrapNumericODataResult(parsed) ?? 0;
}

export async function calculateTravelTimesNNearestNeighbors(accessToken: string, n?: number) {
  const payload = await fetchOData<unknown>(
    accessToken,
    buildUrl('calculateTravelTimesNNearestNeighbors', typeof n === 'number' ? [['n', n]] : undefined)
  );

  const parsed = parseODataFunctionResult<unknown>(payload, 'calculateTravelTimesNNearestNeighbors');
  return unwrapNumericODataResult(parsed) ?? 0;
}

export type ImageCompressionResult = {
  processed: number;
  compressed: number;
  skipped: number;
  failed: number;
  bytesSaved: number;
  hasMore: boolean;
  nextAfterId: string | null;
};

export async function compressExistingImages(accessToken: string, afterId?: string) {
  const payload = await mutateOData<unknown>(accessToken, buildUrl('compressExistingImages'), {
    method: 'POST',
    body: JSON.stringify({ batchSize: 10, ...(afterId ? { afterId } : {}) }),
  });
  const result = parseODataFunctionResult<ImageCompressionResult>(payload, 'compressExistingImages');
  // OData may encode Integer64 byte counts as strings.
  return { ...result, bytesSaved: Number(result.bytesSaved) };
}

export async function addElevationToAllTravelTimes(accessToken: string) {
  const payload = await fetchOData<unknown>(accessToken, buildUrl('addElevationToAllTravelTimes'));
  const parsed = parseODataFunctionResult<unknown>(payload, 'addElevationToAllTravelTimes');
  return parseActionStringResult(parsed);
}

export async function createFriendRequest(accessToken: string, userId: string) {
  return mutateOData<string>(accessToken, buildUrl('Friendships'), {
    method: 'POST',
    body: JSON.stringify({
      toUser_ID: userId,
    }),
  });
}

export async function updateCurrentUserProfile(
  accessToken: string,
  updates: {
    name?: string;
    picture?: string;
  },
  currentUserId?: string
) {
  const resolvedCurrentUserId = safeTrim(currentUserId) || (await fetchCurrentUserRecord(accessToken)).ID;

  return mutateOData<User>(accessToken, buildUrl(buildStringKeyPath('Users', resolvedCurrentUserId)), {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export async function updateCurrentUserOnboardingCompleted(
  accessToken: string,
  onboardingCompleted: boolean,
  currentUserId?: string
) {
  const resolvedCurrentUserId = safeTrim(currentUserId) || (await fetchCurrentUserRecord(accessToken)).ID;

  return mutateOData<User>(accessToken, buildUrl(buildStringKeyPath('Users', resolvedCurrentUserId)), {
    method: 'PATCH',
    body: JSON.stringify({ onboardingCompleted }),
  });
}

export async function uploadAttachment(
  accessToken: string,
  file: UploadableImage
) {
  const attachment = await mutateOData<Attachment>(accessToken, buildUrl('Attachments'), {
    method: 'POST',
    body: JSON.stringify({
      filename: file.fileName,
      mimeType: file.mimeType,
    }),
  });

  const fileResponse = await fetch(file.uri);
  const fileBlob = await fileResponse.blob();
  const contentUrl = buildV2Url(`Attachments/${attachment.ID}/content`);
  const uploadResponse = await fetch(contentUrl, {
    method: 'PUT',
    headers: {
      Accept: 'application/json',
      Authorization: `${appConfig.authMode === 'basic' ? 'Basic' : 'Bearer'} ${accessToken}`,
      'Content-Type': file.mimeType,
    },
    body: fileBlob,
  });

  if (uploadResponse.status === 401) {
    throw unauthorizedError(accessToken);
  }

  if (!uploadResponse.ok) {
    const errorBody = await readErrorBody(uploadResponse);
    throw new HttpStatusError(
      uploadResponse.status,
      errorBody || `Request failed with status ${uploadResponse.status}`,
      errorBody
    );
  }

  return {
    id: attachment.ID,
    url: contentUrl,
  };
}

export async function uploadProfileImage(accessToken: string, file: UploadableImage) {
  const preparedFile = await prepareProfileImageForUpload(file);
  return uploadAttachment(accessToken, preparedFile);
}

export async function updateFriendshipPermission(
  accessToken: string,
  friendshipId: string,
  isAllowedToStampForFriend: boolean
) {
  return mutateOData<string>(accessToken, buildUrl(`Friendships(${friendshipId})`), {
    method: 'PATCH',
    body: JSON.stringify({
      isAllowedToStampForFriend,
    }),
  });
}

export async function stampForGroup(
  accessToken: string,
  payload: {
    stampId: string;
    friendIds: string[];
    includeCurrentUser: boolean;
  },
  withFeedback = false
) {
  const stampId = safeTrim(payload.stampId);
  if (!stampId) {
    throw new Error('Stamp ID is required');
  }

  return mutateOData<unknown>(accessToken, buildUrl(withFeedback ? 'stampForGroupWithFeedback' : 'stampForGroup'), {
    method: 'POST',
    body: JSON.stringify({
      sStampId: stampId,
      bStampForUser: Boolean(payload.includeCurrentUser),
      sGroupUserIds: normalizeIdList(payload.friendIds).join(','),
    }),
  });
}

export function stampForGroupWithFeedback(token: string, payload: Parameters<typeof stampForGroup>[1]) {
  return stampForGroup(token, payload, true);
}

export async function removeFriendship(accessToken: string, friendshipId: string) {
  if (!friendshipId) {
    throw new Error('Friendship ID is required');
  }

  return mutateOData<null>(accessToken, buildUrl(`Friendships(${friendshipId})`), {
    method: 'DELETE',
  });
}

export async function createStamping(accessToken: string, stampId: string) {
  return mutateOData<Stamping>(accessToken, buildUrl('Stampings'), {
    method: 'POST',
    body: JSON.stringify({
      stamp: {
        ID: stampId,
      },
    }),
  });
}

/**
 * Saves several visits in one OData $batch; the atomicity group commits all or none.
 * Callers keep each visit ID across retries, so a repeated batch after a lost response
 * hits a key conflict instead of creating the visit twice.
 */
export async function createStampings(
  accessToken: string, visits: { id: string; stampId: string; bookletId?: string; visitedAt?: string }[], signal?: AbortSignal,
) {
  await mutateAtomicBatch(accessToken, visits.map((visit) => ({
    method: 'POST', url: 'Stampings', body: {
      ID: visit.id, stamp: { ID: visit.stampId },
      ...(visit.bookletId ? { booklet_ID: visit.bookletId } : {}),
      ...(visit.visitedAt ? { visitedAt: visit.visitedAt } : {}),
    },
  })), 'Der Server hat nicht alle Stempel bestätigt.', signal);
}

/**
 * Deletes own visits in one request and returns the IDs the server refused to delete.
 * Visits that are already gone count as deleted. Throws if the outcome is unknown.
 */
export async function deleteStampings(accessToken: string, ids: string[]): Promise<string[]> {
  try {
    await mutateAtomicBatch(accessToken, ids.map((id) => ({ method: 'DELETE', url: `Stampings(${id})` })),
      'Der Server hat nicht alle Löschungen bestätigt.');
    return [];
  } catch (error) {
    if (!(error instanceof HttpStatusError)) throw error;
    // Only a 500 is the server's own answer; a gateway or an incomplete answer leaves it open.
    if (error.status > 500) throw error;
    if (error.status === 500) return ids;
  }
  // One visit deleted elsewhere rejects the whole request.
  const refused: string[] = [];
  for (const id of ids) {
    try { await deleteStamping(accessToken, id); }
    catch (error) {
      if (!(error instanceof HttpStatusError) || error.status > 500) throw error;
      if (error.status !== 404) refused.push(id);
    }
  }
  return refused;
}

/** Moves several visits in one OData $batch; either every visit gets its new time or none does. */
export async function updateStampingDates(accessToken: string, visits: { id: string; visitedAt: string }[]) {
  await mutateAtomicBatch(accessToken, visits.map((visit) => ({
    method: 'PATCH', url: `Stampings(${visit.id})`, body: { visitedAt: visit.visitedAt },
  })), 'Der Server hat nicht alle Änderungen bestätigt.');
}

async function mutateAtomicBatch(
  accessToken: string, requests: { method: string; url: string; body?: unknown }[], unconfirmedMessage: string, signal?: AbortSignal,
) {
  if (!requests.length) return;
  const result = await mutateOData<{ responses?: { id?: unknown; status?: unknown; body?: unknown }[] }>(
    accessToken, buildUrl('$batch'), {
      method: 'POST', signal,
      body: JSON.stringify({
        requests: requests.map(({ method, url, body }, i) => ({
          id: String(i), atomicityGroup: 'stamps', method, url,
          headers: { 'content-type': 'application/json' }, body,
        })),
      }),
    });
  const responses = Array.isArray(result?.responses) ? result.responses : [];
  // An inner 401 (e.g. account changed mid-request) must sign out like an outer one.
  if (responses.some(item => item?.status === 401)) {
    throw unauthorizedError(accessToken);
  }
  const failed = responses.find(item => typeof item?.status === 'number' && item.status >= 400);
  if (failed) {
    throw new HttpStatusError(failed.status as number, JSON.stringify(failed.body ?? ''));
  }
  // Acknowledge only one 2xx answer per request; anything else counts as not saved.
  const confirmed = requests.every((_, i) => {
    const matches = responses.filter(item => item?.id === String(i));
    return matches.length === 1 && typeof matches[0].status === 'number' &&
      matches[0].status >= 200 && matches[0].status < 300;
  });
  if (!confirmed || responses.length !== requests.length) {
    throw new HttpStatusError(502, unconfirmedMessage);
  }
}

export async function upsertStampNote(accessToken: string, stampId: string, note: string) {
  return mutateOData<StampNote>(accessToken, buildUrl('StampNotes'), {
    method: 'POST',
    body: JSON.stringify({
      stamp: {
        ID: stampId,
      },
      note,
    }),
  });
}

export async function updateStamping(accessToken: string, stampingId: string, visitedAt: string) {
  return mutateOData<Stamping>(accessToken, buildUrl(`Stampings(${stampingId})`), {
    method: 'PATCH',
    body: JSON.stringify({
      visitedAt,
    }),
  });
}

export async function deleteStamping(accessToken: string, stampingId: string) {
  return mutateOData<null>(accessToken, buildUrl(`Stampings(${stampingId})`), {
    method: 'DELETE',
  });
}

/** Own booklets, or those of a friend. The primary booklet comes first. */
export async function fetchStampBooklets(accessToken: string, userId?: string) {
  const parameter = userId ? `'${escapeODataString(userId)}'` : 'null';
  return fetchCollection<StampBooklet>(accessToken, `getStampBooklets(userId=${encodeURIComponent(parameter)})`);
}

/** IDs of the stamps in a friend's booklet; the server shares no visit data. */
export function fetchFriendBookletStamps(accessToken: string, userId: string, bookletId: string) {
  return fetchCollection<string>(accessToken,
    `getFriendBookletStamps(userId=${encodeURIComponent(`'${escapeODataString(userId)}'`)},ID=${encodeURIComponent(bookletId)})`);
}

export function fetchGroupBooklets(accessToken: string) {
  return fetchCollection<GroupBooklet>(accessToken, 'getGroupBooklets()');
}

/** Filtering by booklet also returns visits outside the primary booklet, which the server hides otherwise. */
async function fetchBookletStampings(accessToken: string, filter: string) {
  const visits: (VisitStamping & { booklet_ID?: string })[] = [];
  const pageSize = 500;
  for (let skip = 0; ; skip += pageSize) {
    const page = await fetchCollection<VisitStamping & { booklet_ID?: string }>(accessToken, 'Stampings', {
      select: ['ID', 'stamp_ID', 'booklet_ID', 'visitedAt', 'createdAt'],
      filter, orderBy: 'visitedAt desc,ID asc', top: pageSize, skip,
    });
    visits.push(...page);
    if (page.length < pageSize) return visits;
  }
}

export function fetchBookletVisits(accessToken: string, bookletId: string) {
  return fetchBookletStampings(accessToken, `booklet_ID eq ${bookletId}`);
}

/** The latest own visit to one stamp in each booklet, by booklet ID. */
export async function fetchStampVisitsByBooklet(accessToken: string, stampId: string, userId: string) {
  const visits = await fetchBookletStampings(accessToken,
    `createdBy eq '${escapeODataString(userId)}' and stamp_ID eq ${stampId} and booklet_ID ne null`);
  const latest: Record<string, string> = {};
  for (const visit of visits) {
    if (visit.booklet_ID) latest[visit.booklet_ID] ??= visit.visitedAt || visit.createdAt || '';
  }
  return latest;
}

function bookletAction(accessToken: string, action: string, body: { ID: string; name?: string; isPrimary?: boolean }) {
  return mutateOData<unknown>(accessToken, buildUrl(action), { method: 'POST', body: JSON.stringify(body) });
}
export const createStampBooklet = (token: string, booklet: { ID: string; name: string; isPrimary: boolean }) =>
  bookletAction(token, 'createStampBooklet', booklet);
export const renameStampBooklet = (token: string, ID: string, name: string) =>
  bookletAction(token, 'renameStampBooklet', { ID, name });
export const setPrimaryStampBooklet = (token: string, ID: string) => bookletAction(token, 'setPrimaryStampBooklet', { ID });
export const deleteStampBooklet = (token: string, ID: string) => bookletAction(token, 'deleteStampBooklet', { ID });

export async function fetchOwnStampings(accessToken: string, stampIds: string[], currentUserId: string) {
  const visits = await fetchOwnVisits(accessToken, stampIds, currentUserId);
  return new Map([...visits].map(([stampId, own]) => [stampId, own.map((visit) => visit.ID)]));
}

// Keep the encoded OR filter around 1.3 KB even for large selections.
export async function fetchOwnVisits(accessToken: string, stampIds: string[], currentUserId: string) {
  const visits = new Map<string, VisitStamping[]>();
  for (const id of stampIds) {
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) throw new Error('Invalid stamp ID');
    visits.set(id, []);
  }
  const ids = [...visits.keys()];
  const chunkSize = 20;
  const pageSize = 200;
  for (let start = 0; start < ids.length; start += chunkSize) {
    const chunk = ids.slice(start, start + chunkSize);
    const places = chunk.map((id) => `stamp_ID eq ${id}`).join(' or ');
    const filter = `createdBy eq '${escapeODataString(currentUserId)}' and (${places})`;
    for (let skip = 0; ; skip += pageSize) {
      const page = await fetchCollection<VisitStamping>(accessToken, 'Stampings', [
        ['$select', 'ID,stamp_ID,createdBy,visitedAt,createdAt'],
        ['$filter', filter],
        ['$orderby', 'ID asc'],
        ['$top', pageSize],
        ['$skip', skip],
      ]);
      for (const visit of page) {
        if (visit.createdBy === currentUserId && visit.stamp_ID && chunk.includes(visit.stamp_ID)) {
          visits.get(visit.stamp_ID)?.push(visit);
        }
      }
      if (page.length < pageSize) break;
    }
  }
  return visits;
}

export async function fetchStampNoticeReportCooldown(accessToken: string, stampId: string) {
  const result = await fetchOData<{ until: string | null }>(
    accessToken,
    buildUrl(`getStampNoticeReportCooldown(stampId=${stampId})`),
  );
  return result.until;
}

export function reportStampNotice(accessToken: string, stampId: string, kind: StampNotice['kind'], message: string) {
  return mutateOData(accessToken, buildUrl('reportStampNotice'), {
    method: 'POST', body: JSON.stringify({ stampId, kind, message }),
  });
}
export function fetchPendingNoticeCount(accessToken: string) {
  return fetchOData<number>(accessToken, buildUrl('StampNotices/$count', {
    filter: "source eq 'community' and status eq 'pending'",
  }));
}

export async function fetchNoticeReports(accessToken: string) {
  const reports: StampNoticeReport[] = [];
  const pageSize = 250;
  for (let skip = 0; ; skip += pageSize) {
    const page = await fetchCollection<StampNoticeReport>(accessToken, 'StampNotices', {
      expand: { stamp: { select: ['number', 'name'] } },
      select: ['ID', 'stamp_ID', 'source', 'status', 'kind', 'message', 'createdAt'],
      orderBy: 'createdAt desc,ID asc',
      top: pageSize,
      skip,
    });
    reports.push(...page);
    if (page.length < pageSize) return reports;
  }
}
export function reviewStampNotice(accessToken: string, noticeId: string, status: string) {
  return mutateOData(accessToken, buildUrl('reviewStampNotice'), {
    method: 'POST', body: JSON.stringify({ noticeId, status }),
  });
}
export async function syncOfficialNotices(accessToken: string, preview: boolean): Promise<NoticeSyncResult> {
  const result = await mutateOData<{ value: string }>(accessToken, buildUrl('syncOfficialNotices'), {
    method: 'POST', body: JSON.stringify({ preview }),
  });
  return JSON.parse(result.value);
}

// Stable client IDs make a retried POST safe even if its first response was lost.
// The existing CAP CREATE validates the stamp and records the authenticated owner.
export async function syncOfflineStamping(
  accessToken: string,
  userId: string,
  entry: { id: string; stamp: { ID: string }; visitedAt: string; bookletId?: string; otherBooklet?: boolean; quick?: boolean },
) {
  if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(entry.id) || !Number.isFinite(Date.parse(entry.visitedAt))) {
    throw new HttpStatusError(400, 'Ungültiger lokaler Besuch.');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    try {
      const send = (bookletId?: string) => mutateOData<VisitStamping | null>(accessToken, buildUrl('Stampings'), {
        method: 'POST', signal: controller.signal,
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ ID: entry.id, stamp: { ID: entry.stamp.ID }, visitedAt: entry.visitedAt,
          ...(bookletId ? { booklet_ID: bookletId } : {}) }),
      });
      try { await send(entry.bookletId); }
      catch (error) {
        // The remembered primary booklet may be gone, for example after an account takeover.
        // Without an ID the server uses the current one; a missing stamp is rejected again.
        if (!(error instanceof HttpStatusError) || error.status !== 404 || !entry.bookletId || entry.otherBooklet || entry.quick) throw error;
        await send();
      }
    } catch (error) {
      // CAP/SQLite reports duplicate keys as 400; PostgreSQL may report 409.
      if (!(error instanceof HttpStatusError) || ![400, 409].includes(error.status)) throw error;
      // A UUID conflict only acknowledges an identical visit owned by this account.
      const existing = await fetch(buildUrl(`Stampings(${entry.id})`), {
        signal: controller.signal,
        headers: {
          Accept: COMPACT_ODATA_ACCEPT,
          Prefer: COMPACT_ODATA_PREFER,
          Authorization: `${appConfig.authMode === 'basic' ? 'Basic' : 'Bearer'} ${accessToken}`,
        },
      });
      // A failed verification can be temporary even when the POST returned a conflict.
      if (existing.status === 401) {
        throw unauthorizedError(accessToken);
      }
      if (!existing.ok) {
        if (existing.status === 404) throw error;
        throw new HttpStatusError(existing.status, 'Der Besuch konnte nicht überprüft werden.');
      }
      const visit = await existing.json() as VisitStamping;
      if (visit.ID !== entry.id || visit.createdBy !== userId || visit.stamp_ID !== entry.stamp.ID ||
        Date.parse(visit.visitedAt || '') !== Date.parse(entry.visitedAt)) throw error;
    }
  } finally { clearTimeout(timeout); }
}

// Server-side comparison is atomic; a preceding GET alone would race other devices.
export async function syncStampNote(accessToken: string, stampId: string, note: string, base: StampNote | null) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const result = await mutateOData<{ conflict: boolean; current: StampNote | null }>(accessToken, buildUrl('syncStampNote'), {
      method: 'POST', signal: controller.signal,
      body: JSON.stringify({ stampId, note, expectedId: base?.ID ?? null,
        expectedModifiedAt: base?.modifiedAt ?? null, expectedNote: base?.note ?? null }),
    });
    // Never acknowledge malformed/empty responses, including an older backend.
    if (!result || typeof result.conflict !== 'boolean' ||
      (result.current !== null && (typeof result.current?.ID !== 'string' || typeof result.current?.note !== 'string')) ||
      (!result.conflict && (!result.current || result.current.note !== note.trim()))) {
      throw new Error('Der Server hat die Notiz nicht bestätigt.');
    }
    return result;
  } finally { clearTimeout(timeout); }
}

/** Only the authenticated subject is used server-side; never pass a target user ID. */
export async function exportMyData(accessToken: string): Promise<string> {
  const result = await mutateOData<{ value: string }>(accessToken, buildUrl('exportMyData'), {
    method: 'POST', body: JSON.stringify({}),
  });
  return result.value;
}
export async function deleteMyAccount(accessToken: string, appleAuthorizationCode?: string | null): Promise<string> {
  const result = await mutateOData<{ value: string }>(accessToken, buildUrl('deleteMyAccount'), {
    method: 'POST', body: JSON.stringify({ confirmation: 'DELETE', ...(appleAuthorizationCode ? { appleAuthorizationCode } : {}) }),
  });
  return result.value;
}

export type LegacyAccountCandidate = {
  found: boolean;
  name: string | null;
  picture: string | null;
  stampCount: number;
  tourCount: number;
  friendCount: number;
  currentStampCount: number;
  currentTourCount: number;
};
export async function fetchLegacyAccountCandidate(accessToken: string): Promise<LegacyAccountCandidate> {
  const result = parseODataFunctionResult<Partial<LegacyAccountCandidate> | null>(
    await fetchOData<unknown>(accessToken, buildUrl('getLegacyAccountCandidate()')),
    'getLegacyAccountCandidate'
  );
  const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  return {
    found: result?.found === true,
    name: typeof result?.name === 'string' && result.name.trim() ? result.name : null,
    picture: typeof result?.picture === 'string' && result.picture.trim() ? result.picture.trim() : null,
    stampCount: count(result?.stampCount),
    tourCount: count(result?.tourCount),
    friendCount: count(result?.friendCount),
    currentStampCount: count(result?.currentStampCount),
    currentTourCount: count(result?.currentTourCount),
  };
}
export async function linkLegacyAccount(accessToken: string) {
  return parseActionStringResult(await mutateOData(accessToken, buildUrl('linkLegacyAccount'), {
    method: 'POST', body: JSON.stringify({}),
  }));
}

export type NewsletterConsentPlace = 'onboarding' | 'profile';
export type NewsletterConsent = {
  granted: boolean;
  grantedAt: string | null;
  email: string | null;
  textVersion: string;
  /** Wording to show, or the one agreed to; null without an e-mail address. */
  text: string | null;
};
function toNewsletterConsent(payload: unknown, name: string): NewsletterConsent {
  const result = parseODataFunctionResult<Partial<NewsletterConsent> | null>(payload, name);
  if (typeof result?.granted !== 'boolean' || typeof result.textVersion !== 'string') {
    throw new Error('Unerwartete Antwort zur Newsletter-Einwilligung.');
  }
  return {
    granted: result.granted,
    grantedAt: result.grantedAt ?? null,
    email: result.email ?? null,
    textVersion: result.textVersion,
    text: result.text ?? null,
  };
}
export async function fetchNewsletterConsent(accessToken: string) {
  return toNewsletterConsent(await fetchOData(accessToken, buildUrl('getNewsletterConsent()')), 'getNewsletterConsent');
}
export async function grantNewsletterConsent(
  accessToken: string, shown: Pick<NewsletterConsent, 'textVersion' | 'email'>, place: NewsletterConsentPlace
) {
  return toNewsletterConsent(await mutateOData(accessToken, buildUrl('grantNewsletterConsent'), {
    method: 'POST', body: JSON.stringify({ textVersion: shown.textVersion, email: shown.email, place }),
  }), 'grantNewsletterConsent');
}
export async function withdrawNewsletterConsent(accessToken: string, place: NewsletterConsentPlace) {
  return toNewsletterConsent(await mutateOData(accessToken, buildUrl('withdrawNewsletterConsent'), {
    method: 'POST', body: JSON.stringify({ place }),
  }), 'withdrawNewsletterConsent');
}

export async function reportUser(accessToken: string, targetUser: string, reason: string) {
  return parseActionStringResult(await mutateOData(accessToken, buildUrl('reportUser'), {
    method: 'POST', body: JSON.stringify({ targetUser, reason }),
  }));
}
export async function blockUser(accessToken: string, targetUser: string) {
  return parseActionStringResult(await mutateOData(accessToken, buildUrl('blockUser'), {
    method: 'POST', body: JSON.stringify({ targetUser }),
  }));
}
export async function unblockUser(accessToken: string, targetUser: string) {
  return parseActionStringResult(await mutateOData(accessToken, buildUrl('unblockUser'), {
    method: 'POST', body: JSON.stringify({ targetUser }),
  }));
}
export async function fetchSafetyProfiles(accessToken: string, query: string, byId = false) {
  const value = escapeODataString(query.trim());
  return fetchCollection<User>(accessToken, 'Users', {
    select: ['ID', 'name', 'picture'],
    filter: byId ? `ID eq '${value}'` : `contains(tolower(name),'${value.toLowerCase()}')`,
    top: byId ? 1 : 12,
  });
}
export async function fetchMyBlocks(accessToken: string) {
  return fetchCollection<{ toUser: string; name?: string }>(accessToken, 'MyBlocks');
}
export async function fetchContentReports(accessToken: string) {
  return fetchCollection<{ ID: string; targetUser: string; reason: string; status: string }>(accessToken, 'ContentReports', { orderBy: ['createdAt desc'], top: 100 });
}
export async function moderateReportedUser(accessToken: string, reportId: string, reason: string) {
  return parseActionStringResult(await mutateOData(accessToken, buildUrl('moderateReportedUser'), {
    method: 'POST', body: JSON.stringify({ reportId, reason }),
  }));
}

export type ModerationMailPreview = { subject: string; text: string; deliveryConfigured: boolean };
/** The mail as the affected person reads it. Without `reportId`: rejection of a profile picture. */
export async function previewModerationDecision(accessToken: string, reason: string, reportId?: string) {
  return mutateOData<ModerationMailPreview>(accessToken, buildUrl('previewModerationDecision'), {
    method: 'POST', body: JSON.stringify({ reportId: reportId ?? null, reason }),
  });
}
export type ModerationDecision = {
  ID: string; targetUser: string; measure: string; affected?: string | null; restrictionExisted?: boolean | null; reason?: string | null; decidedAt: string;
  deliveryStatus: string; deliveryError?: string | null; attempts: number; sentAt?: string | null;
};
export async function fetchModerationDecisions(accessToken: string) {
  return fetchCollection<ModerationDecision>(accessToken, 'ModerationDecisions', { orderBy: ['decidedAt desc'], top: 50 });
}
export async function retryModerationDecision(accessToken: string, decisionId: string) {
  return parseActionStringResult(await mutateOData(accessToken, buildUrl('retryModerationDecision'), {
    method: 'POST', body: JSON.stringify({ decisionId }),
  }));
}

export type RestrictedProfile = { ID: string; name?: string | null; email?: string | null };
export async function fetchRestrictedProfiles(accessToken: string) {
  return fetchCollection<RestrictedProfile>(accessToken, 'RestrictedProfiles', { orderBy: ['email asc', 'ID asc'] });
}
/** Ends the publishing restriction; removed content is not restored. */
export async function liftContentRestriction(accessToken: string, targetUser: string, reason: string) {
  return parseActionStringResult(await mutateOData(accessToken, buildUrl('liftContentRestriction'), {
    method: 'POST', body: JSON.stringify({ targetUser, reason }),
  }));
}

export async function closeReport(accessToken: string, reportId: string) {
  return parseActionStringResult(await mutateOData(accessToken, buildUrl('closeReport'), {
    method: 'POST', body: JSON.stringify({ reportId }),
  }));
}

export type PendingProfilePicture = {
  ID: string; name?: string; picture?: string; pendingPicture: string; pendingPictureHash: string;
  pendingPictureSince?: string;
};
export async function fetchPendingProfilePictures(accessToken: string) {
  return fetchCollection<PendingProfilePicture>(accessToken, 'PendingProfilePictures', {
    orderBy: ['pendingPictureSince asc'], top: 100,
  });
}
/** Identifies the reviewed version; the server answers 409 if the picture changed meanwhile. */
export async function reviewProfilePicture(accessToken: string, entry: PendingProfilePicture, approve: boolean, reason?: string) {
  return parseActionStringResult(await mutateOData(accessToken, buildUrl('reviewProfilePicture'), {
    method: 'POST',
    body: JSON.stringify({ userId: entry.ID, picture: entry.pendingPicture, hash: entry.pendingPictureHash, approve, reason }),
  }));
}

export type SpecialStampInitialization = {
  preview: boolean; checkedAt: string; total: number; existing: number;
  created: number; pending: number; withoutCoordinates: number;
  conflicts: { catalogKey: string; name: string; existingId: string }[];
  /** Catalogue entries without a verified map position; `stampId` is set once the entry exists in the DB. */
  unlocated?: UnlocatedSpecialStamp[];
};
export type UnlocatedSpecialStamp = {
  catalogKey: string; number: string; name: string; locationStatus: string;
  availability: string; sourceUrl: string; stampId: string | null;
};
export async function initializeSpecialStamps(token: string, preview = true): Promise<SpecialStampInitialization> {
  const result = await mutateOData<unknown>(token, buildUrl('initializeSpecialStamps'), {
    method: 'POST', body: JSON.stringify({ preview }),
  });
  const raw = parseActionStringResult(result);
  if (!raw) throw new Error('Die Initialisierung konnte nicht bestätigt werden.');
  return JSON.parse(raw) as SpecialStampInitialization;
}


export type ThemeCatalogItem = {
  ID: string; code: string; edition: string; name: string; kind: 'booklet' | 'trail'; badgeId?: string;
  sourceUrl: string; rulesNote: string; expectedStampCount: number; collectedCount: number;
  requiredCount: number; requiredCollected: number; optionalCollected: number; minimumOptionalCount: number;
  regularVisitTarget: number; regularVisited: number; complete: boolean;
  stamps: { stampId: string; number: string; name: string; stampType: string; required: boolean; visited: boolean }[];
};

export async function fetchThemeCatalog(accessToken: string) {
  return fetchCollection<ThemeCatalogItem>(accessToken, 'getThemeCatalog()');
}

export type AdminProfile = { ID: string; name: string | null; email: string | null };
export type AdminRole = { subject: string; email: string | null; enabled: boolean };

export async function searchAdminProfiles(token: string, term: string) {
  const result = await mutateOData<{ value: AdminProfile[] }>(token, buildUrl('searchAdminProfiles'), {
    method: 'POST', body: JSON.stringify({ term }),
  });
  return result.value;
}

export function getAdminRole(token: string, targetUser: string) {
  return mutateOData<AdminRole>(token, buildUrl('getAdminRole'), {
    method: 'POST', body: JSON.stringify({ targetUser }),
  });
}

export function setAdminRole(token: string, targetUser: string, subject: string, enabled: boolean) {
  return mutateOData<AdminRole>(token, buildUrl('setAdminRole'), {
    method: 'POST', body: JSON.stringify({ targetUser, subject, enabled }),
  });
}
