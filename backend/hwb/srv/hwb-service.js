const { addAbortListener } = require('node:events');
const { regularStampKeys, indexTourStampProgress, summarizeTourStamps } = require('./tour-stamp-counts');
const { primaryVisits, primaryBookletIds, otherBookletVisitIds, resolveGroupMembers, visibleGroupMemberIds,
  groupBookletVisits } = require('./stamp-booklets');
const cds = require('@sap/cds/lib')
const {
  v4: uuidv4,
  v5: uuidv5
} = require('uuid');

const {
  onAfterFriendshipCreate,
  acceptPendingFriendshipRequest,
  onBeforeFriendshipCreate,
  onBeforeFriendshipDelete,
} = require('./friendships');

const { default: fetch } = require('node-fetch');
const routingManager = require('./routingManager');
const { buildCurrentValidityFilter } = require('./current-validity-filter');
const tourAutomation = require('./tour-automation');
const { createTourPreview, parseRouteCoordinates } = require('./tour-preview');
const { isDriveTravelMode, sumTourElevation, isTourElevationIncomplete } = require('./tour-elevation');
const { readTourStart, buildStartLegs, toStartRow, addStartToTotals, addOwnStarts, readOnlyStops, deleteTourStart } = require('./tour-start');
const { routePreviewVersion, tileJsonUrl } = require('./tour-preview-map');
const { compactPositionString, compactCoordinatesResult } = require('./route-geometry');
const { brouterUrl, fetchBRouterRoute, routeElevations } = require('./brouter');
const { isFaster, limited, withLiveWays } = require('./live-ways');
const { GoogleMapsBudgetExceeded, GoogleMapsUnavailable, configuredLimit, googleMapsApiKey, readGoogleMapsJson,
  reserveGoogleMapsRequest } = require('./google-maps-budget');

// Automatic suggestions replace chained drives by direct ones. Bounds the Google
// requests and the waiting time of a single search.
const MAX_DIRECT_DRIVES_PER_SEARCH = 10;
const DIRECT_DRIVES_TIMEOUT_MS = 8000;
// An outage must not use up the monthly limit shared with manual tours.
const MAX_ROUTE_FAILURES = 3;
// That many refused pairs in a row mean that the request itself is wrong.
const MAX_REFUSED_ROUTES = 20;
const DIRECT_DRIVE_NAMESPACE = 'b0a4a0f6-0f0b-4c53-9d0c-6f1f6f0f7f52';
const PLACE_SEARCH_MIN_QUERY_LENGTH = 3;
const PLACE_SEARCH_MAX_RESULTS = 8;
const PLACE_SEARCH_DEFAULT_LIMIT = 6;
const PLACE_SEARCH_DEFAULT_LATITUDE = 51.7544;
const PLACE_SEARCH_DEFAULT_LONGITUDE = 10.6182;
const PLACE_SEARCH_BIAS_RADIUS_METERS = 50000;
const PLACE_SEARCH_CACHE_TTL_HIT_MS = 7 * 24 * 60 * 60 * 1000;
const PLACE_SEARCH_CACHE_TTL_EMPTY_MS = 24 * 60 * 60 * 1000;
const STAMP_NOTE_MAX_LENGTH = 500;

// Tour2TravelTime.rank is Int16 and ranks advance in steps of 512.
const MAX_TOUR_SEGMENTS = 63;

// Never a real account ID: route planning for guests ignores all stampings.
const GUEST_PLANNER_ID = ':guest';

module.exports = class api extends cds.ApplicationService {
  init() {
    require('./attachment-images')(this);
    require('./badge-service')(this);
    require('./theme-collections')(this);
    require('./stamp-booklets').register(this);
    require('./app-announcements')(this);
    require('./app-update-prompts')(this);

    require('./stamp-notices').register(this);
    require('./special-stamp-catalog').register(this);
    require('./stamp-photos').register(this);

    // CAP no longer maps database constraint errors. The app recognizes a replayed offline
    // visit by status 400, so a duplicate must not surface as a server error.
    this.on('error', error => {
      if (error.code === '23505' || /^UNIQUE constraint failed/.test(error.message)) {
        Object.assign(error, { status: 400, code: 'ENTITY_ALREADY_EXISTS', message: 'ENTITY_ALREADY_EXISTS' });
      }
    });

    this.on('READ', `Stampboxes`, onStampboxesRead.bind(this))
    this.after('READ', 'Stampboxes', compactCoordinatesResult);
    this.after('READ', 'ParkingSpots', compactCoordinatesResult);
    this.after('READ', 'AllPointsOfInterest', compactCoordinatesResult);

    this.on('READ', 'Tours', onTourRead.bind(this));

    this.after('READ', 'TravelTimes', compactTravelTimesResult);
    this.after('READ', 'Tour2TravelTime', links => {
      reportBrokenTours([links].flat().filter(link => link?.travelTime === null));
      compactTourLinksResult(links);
    });

    this.before('CREATE', 'Tours', prepareCreatedTour);

    this.after('CREATE', 'Tours', (_, req) => upsertTourDetailsById(req.data, cds.entities('hwb.db')));
    // A route change via PATCH gets the same validation, stats and previews as a new tour.
    this.before('UPDATE', 'Tours', async (req) => {
      if (req.data.idListTravelTimes === undefined) return;
      if (!String(req.data.idListTravelTimes || '').split(';').some(Boolean)) {
        return req.reject(400, 'A tour route cannot be cleared; delete the tour instead.');
      }
      await prepareCreatedTour.call(this, req);
      if (req.errors?.length || !req.data.ID) return;
      // Links first, then the tour row: the same lock order as updateTourByPOIList.
      const entities = cds.entities('hwb.db');
      await DELETE.from(entities.Tour2TravelTime).where({ tour_ID: req.data.ID });
      await upsertTourDetailsById(req.data, entities);
      // The start belongs to the route that was just replaced.
      await deleteTourStart(req.data.ID);
    });

    this.after('DELETE', 'Tours', (_, req) => deleteTourStart(req.data.ID));

    this.on('calculateTravelTimesNNearestNeighbors', calculateTravelTimesNNearestNeighbors.bind(this))

    this.on('updateOrderBy', async (req) => {
      const { Stampboxes } = cds.entities('hwb.db');

      let aStampBoxes = await SELECT.from(Stampboxes);

      const updatePromises = aStampBoxes.map(async (oBox) => {
        oBox.orderBy = oBox.number.padStart(3, '0');

        await UPDATE(Stampboxes)
          .set({
            orderBy: oBox.orderBy
          })
          .where({ ID: oBox.ID });
      });

      await Promise.all(updatePromises);

      return `Updated ${aStampBoxes.length} Boxes`;
    });

    this.on('getMissingTravelTimesCount', getMissingTravelTimesCount.bind(this))

    this.on('searchHikingRoutes', searchHikingRoutes)
    this.on('getRouteToStampFromPosition', getRouteToStampFromPosition)

    this.on("DeleteSpotWithRoutes", deleteSpotWithRoutes)

    this.on("getTourByIdListTravelTimes", getTourByIdListTravelTimes)

    this.on("updateTourByPOIList", updateTourByPOIList)
    this.on('backfillMissingVisitedAt', backfillMissingVisitedAt)

    this.on('READ', 'TypedTravelTimes', async (req) => {
      // const db = cds.transaction(req);

      return typedTravelTimes;
    });

    this.on('addElevationToAllTravelTimes', addElevationToAllTravelTimes)

    this.on('stampForGroup', stampForGroup)
    this.on('stampForGroupWithFeedback', stampForGroup)
    this.on('getStampFriendVisits', getStampFriendVisits)
    this.on('getUsersProgress', getUsersProgress)
    this.on('searchPlacesByName', searchPlacesByName)

    this.before('CREATE', 'Friendships', onBeforeFriendshipCreate);

    this.after('CREATE', 'Friendships', (_, req) => onAfterFriendshipCreate(req.data));

    this.before('DELETE', 'Friendships', onBeforeFriendshipDelete);

    this.on('getCurrentUser', async (req) => {
      const ExternalUsers = cds.entities('hwb.db').ExternalUsers;
      const currentUser = await SELECT.one.from(ExternalUsers).where({ ID: req.user.id });
      if (currentUser && currentUser.ID) {
        currentUser.roles = req.user._roles;
        // The owner sees a picture that still waits for review; others get the approved one.
        currentUser.pictureInReview = !!currentUser.pendingPicture;
        if (currentUser.pendingPicture) currentUser.picture = currentUser.pendingPicture;
        for (const key of ['pictureAttachment', 'pendingPicture', 'pendingPictureAttachment', 'pendingPictureHash',
          'pendingPictureSince', 'providerPictureSource', 'pictureOptOut']) delete currentUser[key];
      }
      return currentUser;
    });

    this.on('getCurrentUserID', async (req) => {
      return req.user;
    });

    this.on('getServerInfo', () => ({
      version: require('../package.json').version,
      serverTime: new Date().toISOString(),
    }));

    this.on('getVersion', async (req) => {
      return process.env.npm_package_version || require('../package.json').version;
    });

    this.on('acceptPendingFriendshipRequest', acceptPendingFriendshipRequest);

    this.after('READ', 'Users', addIsFriend.bind(this));

    this.after('READ', 'MyFriends', addIsAllowedToStampForFriend.bind(this));

    this.before("CREATE", "Stampings", verifyStampingIsForBox)
    this.before("CREATE", "Stampings", applyDefaultVisitTimestamp)
    this.before("CREATE", "StampNotes", validateAndNormalizeStampNoteCreate.bind(this))
    this.before("UPDATE", "StampNotes", validateAndNormalizeStampNoteUpdate.bind(this))
    this.on("CREATE", "StampNotes", upsertStampNote.bind(this))
    this.on('syncStampNote', syncStampNote.bind(this));

    require('./account-privacy').registerAccountPrivacy(this);
    require('./legacy-account-link').registerLegacyAccountLink(this);
    require('./newsletter-consent').registerNewsletterConsent(this);
    require('./community-safety').registerCommunitySafety(this);
    require('./admin-roles').registerAdminRoles(this);

    return super.init()
  }
}

async function verifyStampingIsForBox(req) {
  const { stamp } = req.data;
  const db = cds.entities('hwb.db');

  if (!stamp) {
      req.error(400, 'Stampbox is required for the stamping.');
      console.log(req.data)
      return;
  }

  const existingStampbox = await SELECT.from(db.Stampboxes).where({ ID: stamp.ID });
  if (!existingStampbox || existingStampbox.length === 0) {
      req.error(404, `Stampbox with ID ${stamp} does not exist.`);
      return;
  }
}

function applyDefaultVisitTimestamp(req) {
  if (!req.data.visitedAt) {
    req.data.visitedAt = req.data.createdAt || new Date().toISOString();
  }
}

function extractStampIdFromPayload(data = {}) {
  return data.stamp_ID || data.stamp?.ID;
}

async function assertStampExists(req, stampId) {
  const db = cds.entities('hwb.db');
  const existingStampbox = await SELECT.one.from(db.Stampboxes).where({ ID: stampId });
  if (!existingStampbox) {
    req.error(404, `Stampbox with ID ${stampId} does not exist.`);
    return false;
  }
  return true;
}

function normalizeAndValidateNote(req, requireNote) {
  if (req.data.note === undefined) {
    if (requireNote) {
      req.error(400, 'Note is required.');
      return false;
    }
    return true;
  }

  if (typeof req.data.note !== 'string') {
    req.error(400, 'Note must be a string.');
    return false;
  }

  req.data.note = req.data.note.trim();
  if (req.data.note.length > STAMP_NOTE_MAX_LENGTH) {
    req.error(400, `Note must be at most ${STAMP_NOTE_MAX_LENGTH} characters long.`);
    return false;
  }

  return true;
}

async function validateAndNormalizeStampNoteCreate(req) {
  const stampId = extractStampIdFromPayload(req.data);
  if (!stampId) {
    req.error(400, 'Stampbox is required for the note.');
    return;
  }

  if (!(await assertStampExists.call(this, req, stampId))) {
    return;
  }

  if (!normalizeAndValidateNote(req, true)) {
    return;
  }

  req.data.stamp = { ID: stampId };
  req.data.stamp_ID = stampId;
}

function validateAndNormalizeStampNoteUpdate(req) {
  if (req.data.stamp || req.data.stamp_ID) {
    req.error(400, 'Changing the referenced stamp is not supported.');
    return;
  }

  normalizeAndValidateNote(req, false);
}

async function syncStampNote(req) {
  if (!normalizeAndValidateNote(req, true)) return;
  const { stampId, note, expectedId, expectedModifiedAt, expectedNote } = req.data;
  if (!stampId || !await assertStampExists.call(this, req, stampId)) return req.reject(404, 'Stamp not found.');
  const tx = cds.transaction(req);
  const db = cds.entities('hwb.db');
  // A parent row exists even for the first note. Lock it before reading, so two
  // devices cannot both pass a check against an absent note (Postgres included).
  await tx.run(SELECT.one.from(db.Stampboxes).where({ ID: stampId }).forUpdate());
  const current = await tx.run(SELECT.one.from(db.StampNotes).where({ createdBy: req.user.id, stamp_ID: stampId }).forUpdate());
  // A lost response is safe to replay; equal contents need no write.
  if (current && current.note === note) return { conflict: false, current };
  const matches = current
    ? expectedId === current.ID && expectedNote === current.note && expectedModifiedAt &&
      new Date(expectedModifiedAt).getTime() === new Date(current.modifiedAt).getTime()
    : !expectedId && !expectedModifiedAt;
  if (!matches) return { conflict: true, current: current || null };
  if (current) {
    await tx.update(db.StampNotes).set({ note }).where({ ID: current.ID });
  } else {
    await tx.create(db.StampNotes).entries({ ID: uuidv4(), stamp_ID: stampId, note });
  }
  return { conflict: false, current: await tx.run(SELECT.one.from(db.StampNotes)
    .where({ createdBy: req.user.id, stamp_ID: stampId })) };
}

async function upsertStampNote(req) {
  const tx = cds.transaction(req);
  const db = cds.entities('hwb.db');
  const { StampNotes } = db;

  const stampId = extractStampIdFromPayload(req.data);
  const createdBy = req.user.id;

  // Serialize creation as well as updates for a stamp, including legacy online writers.
  await tx.run(SELECT.one.from(db.Stampboxes).where({ ID: stampId }).forUpdate());
  const [existingNote] = await tx.read(StampNotes).where({ createdBy, stamp_ID: stampId });

  if (existingNote) {
    await tx.update(StampNotes)
      .set({ note: req.data.note })
      .where({ ID: existingNote.ID });
    const [updatedNote] = await tx.read(StampNotes).where({ ID: existingNote.ID });
    return updatedNote;
  }

  const ID = req.data.ID || uuidv4();
  await tx.create(StampNotes).entries({
    ID,
    stamp_ID: stampId,
    note: req.data.note
  });

  const [createdNote] = await tx.read(StampNotes).where({ ID });
  return createdNote;
}

async function onTourRead(req, next) {
  let tours = await next();
  // CAP also reads a single parent without its ID to check an empty Tours(...)/path.
  if (!tours) return tours;
  const bReturnOnlyFirst = !Array.isArray(tours);
  if (bReturnOnlyFirst) tours = [tours];

  const db = cds.entities('hwb.db');
  const whereConditions = req.query.SELECT.where || [];
  const groupFilterStampings = extractFilters(whereConditions, "!=").groupFilterStampings;

  // Group progress is visit data: keep only the current user and mutual friends.
  const groupUserIds =
    groupFilterStampings && groupFilterStampings.trim().length > 0
      ? await visibleGroupMemberIds(req, groupFilterStampings.split(','))
      : [req.user.id];

  await ensureTourPreviews(db, tours);
  compactTourPathGeometries(tours);
  const result = await addGroupDetailsToTours(db, tours, groupUserIds, req.user.id);
  await addOwnStarts(result, req.user.id);

  return bReturnOnlyFirst ? result[0] : result;
}

function compactTravelTimesResult(results) {
  if (!results) return results;
  const rows = Array.isArray(results) ? results : [results];
  for (const row of rows) {
    if (row && typeof row.positionString === 'string') {
      row.positionString = compactPositionString(row.positionString);
    }
  }
  return results;
}

// Not an error for the reader: the owner has to open the tour to have its route calculated again.
function reportBrokenTours(brokenLinks) {
  const ids = new Set(brokenLinks.map(link => link.tour_ID));
  if (ids.size) console.error(`Tours with missing route segments: ${[...ids].join(', ')}`);
}

function compactTourLinksResult(results) {
  if (!results) return results;
  const rows = Array.isArray(results) ? results : [results];
  for (const row of rows) {
    if (row?.travelTime && typeof row.travelTime.positionString === 'string') {
      row.travelTime.positionString = compactPositionString(row.travelTime.positionString);
    }
  }
  return results;
}

function compactTourPathGeometries(tours) {
  if (!Array.isArray(tours)) return;
  for (const tour of tours) {
    if (Array.isArray(tour?.path)) {
      compactTourLinksResult(tour.path);
    }
  }
}

async function addGroupDetailsToTours(db, tours, groupUserIds, currentUserId) {
  if (!tours || tours.length === 0) return tours || [];

  const users = [...new Set([...groupUserIds, currentUserId].filter(Boolean))];
  const stampBoxes = await SELECT.from(db.Stampboxes).columns('ID', 'number', 'stampType', 'catalogKey');
  const visits = users.length
    ? await SELECT.distinct.from(db.Stampings).columns('createdBy', 'stamp_ID')
      .where(primaryVisits({ createdBy: { in: users }, stamp_ID: { '!=': null } }))
    : [];
  const stampProgress = indexTourStampProgress(stampBoxes, visits.concat(await groupBookletVisits(groupUserIds)));

  // Fetch all links and small edge metadata once per page, rather than per tour.
  const tourIds = tours.map(tour => tour.ID).filter(Boolean);
  const links = tourIds.length
    ? await SELECT.from(db.Tour2TravelTime).columns('tour_ID', 'travelTime_ID', 'rank')
      .where({ tour_ID: { in: tourIds } }).orderBy('rank')
    : [];
  const edgeIds = [...new Set(links.map(link => link.travelTime_ID))];
  const edges = edgeIds.length
    ? await SELECT.from(db.TravelTimes).columns('ID', 'fromPoi', 'toPoi', 'travelMode', 'elevationGain', 'elevationLoss')
      .where({ ID: { in: edgeIds } })
    : [];
  const edgeById = new Map(edges.map(edge => [edge.ID, edge]));
  reportBrokenTours(links.filter(link => !edgeById.has(link.travelTime_ID)));
  const linksByTour = new Map();
  for (const link of links) {
    if (!linksByTour.has(link.tour_ID)) linksByTour.set(link.tour_ID, []);
    linksByTour.get(link.tour_ID).push(link);
  }
  const onlyStops = await readOnlyStops(tourIds.filter(id => !linksByTour.has(id)), currentUserId);

  for (const tour of tours) {
    tour.groupSize = groupUserIds.length;
    let toPois = tour.path?.flatMap(leg => leg.poi ? [leg.poi] : [leg.fromPoi, leg.toPoi]);
    if (tour.ID) {
      const tourLinks = linksByTour.get(tour.ID) || [];
      // The old IN query counted each edge once, even if several links referred to it.
      const tourEdges = [...new Set(tourLinks.map(link => link.travelTime_ID))]
        .map(id => edgeById.get(id)).filter(Boolean);
      // Both ends, because the leg before may be missing.
      toPois = onlyStops.get(tour.ID) ?? tourEdges.flatMap(edge => [edge.fromPoi, edge.toPoi]);
      tour.elevationIncomplete = isTourElevationIncomplete(tour, tourEdges);
    }
    Object.assign(tour, summarizeTourStamps(stampProgress, toPois || [], currentUserId, groupUserIds));
  }
  return tours;
}

function getRequestedSelectColumns(req) {
  const columns = req?.query?.SELECT?.columns;
  if (!Array.isArray(columns) || columns.length === 0) {
    return null;
  }

  const requested = new Set();
  for (const col of columns) {
    if (
      col === '*' ||
      (col && typeof col === 'object' && Array.isArray(col.ref) && col.ref.includes('*'))
    ) {
      return null;
    }
    const name =
      typeof col === 'string'
        ? col
        : col?.as || (Array.isArray(col?.ref) ? col.ref[col.ref.length - 1] : null);
    if (name) {
      requested.add(name);
    }
  }
  return requested;
}

async function onStampboxesRead(req, next) {
  const db = cds.entities('hwb.db');
  applyDefaultCurrentValidityFilter(req);
  // Capture requested columns before the generic DB handler can rewrite SELECT.columns.
  const requestedColumns = getRequestedSelectColumns(req);
  const wants = (field) => requestedColumns === null || requestedColumns.has(field);

  let stampBoxes = await next();
  // CAP also reads a single parent without its ID to check an empty Stampboxes(...)/StampNotes.
  if (!stampBoxes) return stampBoxes;
  const bReturnOnlyFirst = !Array.isArray(stampBoxes);
  if (bReturnOnlyFirst) stampBoxes = [stampBoxes];

  const wantHasVisited = wants('hasVisited');
  const wantGroupSize = wants('groupSize');
  const wantTotalGroupStampings = wants('totalGroupStampings');
  const wantStampedUserIds = wants('stampedUserIds');
  const wantStampedUsers = wants('stampedUsers');
  const wantMyVisitCount = wants('myVisitCount');
  const needsStampings =
    wantHasVisited || wantTotalGroupStampings || wantStampedUserIds || wantStampedUsers || wantMyVisitCount;
  const needsGroupUsers = needsStampings || wantGroupSize;

  const boxIds = stampBoxes.map(box => box.ID).filter(Boolean);
  if (boxIds.length === 0) return bReturnOnlyFirst ? stampBoxes[0] : stampBoxes;

  let groupUserIds = [];
  if (needsGroupUsers) {
    const whereConditions = req.query.SELECT.where || [];
    const groupFilterStampings = extractFilters(whereConditions, "!=").groupFilterStampings;

    // Group progress is visit data: keep only the current user and mutual friends.
    groupUserIds =
      groupFilterStampings && groupFilterStampings.trim().length > 0
        ? await visibleGroupMemberIds(req, groupFilterStampings.split(','))
        : [req.user.id];
  }

  const usersByStamp = new Map();
  const stampedUserIdSet = new Set();
  const myVisitCountByStamp = new Map();
  if (needsStampings && groupUserIds.length > 0) {
    const where = primaryVisits({ createdBy: { in: groupUserIds }, stamp_ID: { in: boxIds } });
    // One row per stamp and user; only count visits when the app asks for them.
    const aStampings = wantMyVisitCount
      ? await SELECT.from(db.Stampings)
        .columns('stamp_ID', 'createdBy', 'count(1) as visitCount')
        .where(where)
        .groupBy('stamp_ID', 'createdBy')
      : await SELECT.distinct.from(db.Stampings).columns('stamp_ID', 'createdBy').where(where);
    for (const stamping of aStampings.concat(await groupBookletVisits(groupUserIds))) {
      if (!usersByStamp.has(stamping.stamp_ID)) usersByStamp.set(stamping.stamp_ID, new Set());
      usersByStamp.get(stamping.stamp_ID).add(stamping.createdBy);
      stampedUserIdSet.add(stamping.createdBy);
      if (stamping.createdBy === req.user.id) {
        myVisitCountByStamp.set(stamping.stamp_ID, Number(stamping.visitCount) || 0);
      }
    }
  }

  const aUsers = wantStampedUsers && stampedUserIdSet.size > 0
    ? await SELECT.from(db.ExternalUsers)
      .columns('ID', 'name', 'picture')
      .where({ ID: { in: [...stampedUserIdSet] } })
    : [];

  // Expanded visits count like myVisitCount: only those of the primary booklet.
  const otherBookletVisits = stampBoxes.some(box => box.Stampings)
    ? await otherBookletVisitIds(req.user.id, boxIds) : new Set();

  const result = stampBoxes.map(box => {
    const stampedUserIds = needsStampings ? [...(usersByStamp.get(box.ID) || [])] : [];

    // Populate only the requested synthetic fields:
    if (wantHasVisited) box.hasVisited = stampedUserIds.includes(req.user.id);
    if (wantGroupSize) box.groupSize = groupUserIds.length;
    if (wantTotalGroupStampings) box.totalGroupStampings = stampedUserIds.length;
    if (wantStampedUserIds) box.stampedUserIds = stampedUserIds;
    if (wantStampedUsers) box.stampedUsers = aUsers.filter(u => stampedUserIds.includes(u.ID));
    if (wantMyVisitCount) box.myVisitCount = myVisitCountByStamp.get(box.ID) || 0;

    if(box.Stampings){
      // XXX path authorization on expands only applies on HANA :(
      // All Stampings are loaded!
      // TODO: rewrite to ensure only needed are loaded
      box.Stampings = box.Stampings.filter(s => s.createdBy == req.user.id && !otherBookletVisits.has(s.ID));
    }
    if (box.StampNotes) {
      // Keep notes private even when loaded through Stampboxes expansions.
      box.StampNotes = box.StampNotes.filter(note => note.createdBy == req.user.id);
    }

    return box;
  });
  if (stampBoxes.$count !== undefined) result.$count = stampBoxes.$count;
  return bReturnOnlyFirst ? result[0] : result;
}

function applyDefaultCurrentValidityFilter(req) {
  const select = req?.query?.SELECT;
  if (!select || hasValidityFilter(select.where) || isReadByKnownId(req)) {
    return;
  }

  const nowIso = new Date().toISOString();
  const currentValidityFilter = buildCurrentValidityFilter(nowIso);

  if (!select.where || select.where.length === 0) {
    select.where = currentValidityFilter;
    return;
  }

  select.where = [{ xpr: select.where }, 'and', { xpr: currentValidityFilter }];
}

function isReadByKnownId(req) {
  if (req?.data?.ID) {
    return true;
  }

  if ((req?.params || []).some(param => param?.ID)) {
    return true;
  }

  const select = req?.query?.SELECT;
  if (!select) {
    return false;
  }

  return hasFieldFilter(select.where, 'ID') || hasIdFilterInFrom(select.from);
}

function hasIdFilterInFrom(from) {
  if (!from?.ref || !Array.isArray(from.ref)) {
    return false;
  }

  return from.ref.some(segment => hasFieldFilter(segment?.where, 'ID'));
}

function hasFieldFilter(filters, fieldName) {
  if (!filters || filters.length === 0) {
    return false;
  }

  for (let i = 0; i < filters.length; i++) {
    const token = filters[i];
    if (token?.xpr && hasFieldFilter(token.xpr, fieldName)) {
      return true;
    }

    const refPath = token?.ref || [];
    if (!refPath.includes(fieldName)) {
      continue;
    }

    const operator = filters[i + 1];
    const valueToken = filters[i + 2];
    if ((operator === '=' || operator === 'in') && valueToken) {
      return true;
    }
  }

  return false;
}

function hasValidityFilter(filters) {
  if (!filters || filters.length === 0) {
    return false;
  }

  for (const token of filters) {
    if (token?.xpr && hasValidityFilter(token.xpr)) {
      return true;
    }

    const refPath = token?.ref || [];
    if (refPath.includes('validFrom') || refPath.includes('validTo')) {
      return true;
    }
  }

  return false;
}


function extractFilters(filters, operator) {
  if (!filters) {
    return null;
  }
  // OData `ne` and the default validity filter each wrap the client filter in an xpr.
  while (filters[0]?.xpr) {
    filters = filters[0].xpr;
  }
  let result = {};
  for (let i = 0; i < filters.length; i++) {
    if (filters[i].ref) {
      // Extract the reference
      let ref = filters[i].ref[0];
      // Check if the next element is '=' and the element after that has a value
      if (filters[i + 1] === operator && filters[i + 2] && filters[i + 2].val) {
        // Store the reference and its value
        result[ref] = filters[i + 2].val;
        // Skip the next two elements
        i += 2;
      }
    }
  }
  return result;
}

async function addIsFriend(users, req) {
  const { MyFriends } = getApiEntities(this) || {};
  if (!MyFriends) throw new Error('Unable to resolve MyFriends view.');
  if (!users) return users;

  const usersList = Array.isArray(users) ? users : [users];
  if (usersList.length === 0 || !usersList[0]?.ID) {
    return users;
  }

  const aFriendships = await SELECT.from(MyFriends).where({ createdBy: req.user.id });
  const aFriendIds = new Set(
    aFriendships
    .filter(f => f.status === 'accepted')
    .map(f => f.ID)
  );
  usersList.forEach(user => {
    user.isFriend = aFriendIds.has(user.ID);
  });
  return Array.isArray(users) ? usersList : usersList[0];
}

async function prepareCreatedTour(req) {
  const db = cds.entities('hwb.db');
  const ids = (req.data.idListTravelTimes || '').split(';').filter(Boolean);
  if (!ids.length) return;
  if (ids.length > MAX_TOUR_SEGMENTS) {
    return req.reject(400, `A tour can contain at most ${MAX_TOUR_SEGMENTS} route segments.`);
  }
  const edges = await SELECT.from(db.TravelTimes).where({ ID: { in: ids } });
  const byId = new Map(edges.map(edge => [edge.ID, edge]));
  if (ids.some(id => !byId.has(id)) || new Set(ids).size !== ids.length) {
    return req.reject(400, 'The tour contains missing or duplicate route segments.');
  }
  const ordered = ids.map(id => byId.get(id));
  if (ordered.some((edge, index) => index > 0 && ordered[index - 1].toPoi !== edge.fromPoi)) {
    return req.reject(400, 'The tour route segments must be connected.');
  }
  const poiIds = new Set(ordered.flatMap(edge => [edge.fromPoi, edge.toPoi]));
  const stamps = await SELECT.from(db.Stampboxes).columns('ID').where({ ID: { in: [...poiIds] } });
  Object.assign(req.data, {
    stampCount: stamps.length,
    distance: ordered.reduce((sum, edge) => sum + (isDriveTravelMode(edge.travelMode) ? 0 : Number(edge.distanceMeters) || 0), 0),
    duration: ordered.reduce((sum, edge) => sum + (Number(edge.durationSeconds) || 0), 0),
    totalElevationGain: sumTourElevation(ordered, 'elevationGain'),
    totalElevationLoss: sumTourElevation(ordered, 'elevationLoss'),
    previewSvg: createTourPreview(ordered),
  });
}

// Tours without a preview are read again with every list, but their reason is logged only once.
const loggedPreviewProblems = new Set();
function logPreviewProblemOnce(tour, reason) {
  const key = `${tour.ID}:${routePreviewVersion(tour.idListTravelTimes)}`;
  if (loggedPreviewProblems.has(key)) return;
  if (loggedPreviewProblems.size >= 1000) loggedPreviewProblems.clear();
  loggedPreviewProblems.add(key);
  console.error(`Tour ${tour.ID} has no preview: ${reason}`);
}

async function ensureTourPreviews(db, tours) {
  const list = tours || [];
  // The map image is identified by its route: GET /tour-preview/<ID>.webp?v=<version>
  // renders it on demand, so reading the list never waits for rendering.
  const mapPreviews = Boolean(tileJsonUrl());
  for (const tour of list) {
    if (!('previewImageVersion' in tour)) continue;
    tour.previewImageVersion = mapPreviews ? routePreviewVersion(tour.idListTravelTimes) : null;
  }
  const missingSvg = list.filter(tour => !tour.previewSvg && tour.idListTravelTimes);
  if (!missingSvg.length) return;
  const ids = [...new Set(missingSvg.flatMap(tour => tour.idListTravelTimes.split(';').filter(Boolean)))];
  const edges = ids.length
    ? await SELECT.from(db.TravelTimes).columns('ID', 'positionString').where({ ID: { in: ids } }) : [];
  const byId = new Map(edges.map(edge => [edge.ID, edge]));
  for (const tour of missingSvg) {
    const route = tour.idListTravelTimes.split(';').filter(Boolean).map(id => byId.get(id));
    // Without any geometry there is no map image either, so do not offer its URL to clients.
    if (parseRouteCoordinates(route.filter(Boolean)).length < 2) {
      if ('previewImageVersion' in tour) tour.previewImageVersion = null;
      logPreviewProblemOnce(tour, `its ${route.length} route segments have no coordinates.`);
      continue;
    }
    // Never store the picture of a shortened route.
    if (route.includes(undefined)) {
      logPreviewProblemOnce(tour, `${route.filter(edge => !edge).length} of ${route.length} stored route segments are missing.`);
      continue;
    }
    tour.previewSvg = createTourPreview(route);
    await UPDATE(db.Tours).set({ previewSvg: tour.previewSvg }).where({ ID: tour.ID });
  }
}

function upsertTourDetailsById(req, entities) {
  const { Tour2TravelTime } = entities;
  //TODO recalculate Details of distance & duration
  const aTravelTimeIds = (req.idListTravelTimes || "").split(";").filter(Boolean);
  if (!aTravelTimeIds.length) return;
  let rank = 0;
  let aTour2TravelTime = aTravelTimeIds.map(travelTime_ID => {
    rank = rank + 512;
    return {
      travelTime_ID,
      tour_ID: req.ID,
      rank
    }
  })
  return UPSERT(aTour2TravelTime).into(Tour2TravelTime);
}

async function deleteSpotWithRoutes(req) {
  let poiIdToDelete = req.data.SpotId
  const full = cds.entities('hwb.db');
  const { Stampboxes, ParkingSpots, TravelTimes, Tour2TravelTime, Tours } = full;

  const links = await SELECT.distinct.from(Tour2TravelTime).columns('tour_ID').where({
    travelTime_ID: { in: SELECT.from(TravelTimes).columns('ID').where({ fromPoi: poiIdToDelete }).or({ toPoi: poiIdToDelete }) }
  });
  // Links of deleted tours may remain, so only count tours that still exist.
  const tours = links.length
    ? await SELECT.from(Tours).columns('ID').where({ ID: { in: links.map(link => link.tour_ID) } }) : [];
  if (tours.length) {
    return req.reject(409, `Dieser Ort kann nicht gelöscht werden: ${tours.length === 1
      ? 'Eine gespeicherte Tour nutzt' : `${tours.length} gespeicherte Touren nutzen`} seine Wege.`);
  }

  let result = 0;
  // result += await DELETE.from(Stampboxes).where({ ID: poiIdToDelete });
  result += await DELETE.from(ParkingSpots).where({ ID: poiIdToDelete });
  result += await DELETE.from(TravelTimes).where({ fromPoi: poiIdToDelete });
  result += await DELETE.from(TravelTimes).where({ toPoi: poiIdToDelete });
  return result;
}

async function updateTourByPOIList(req) {
  return handleTourByPOIList.call(this, req, { persist: true });
}

function getApiEntities(service) {
  if (!service) {
    return {};
  }

  const entities = service.entities || service.api?.entities;
  return typeof entities === "function" ? entities(service.name) : entities || {};
}

async function handleTourByPOIList(req, options = { persist: true }) {
  const persist = options.persist !== false;
  let id = req.data.TourID;
  let poiList = req.data.POIList;

  const { typedTravelTimes } = getApiEntities(this) || {};
  const { Stampboxes, ParkingSpots, TravelTimes, Tour2TravelTime, Tours, TourStarts, Stampings } = cds.entities('hwb.db');
  if (!typedTravelTimes) {
    req.error(500, "Unable to resolve travel time view.");
    return;
  }
  if (!id) {
    req.error(400, "TourID is required.");
    return;
  }
  if (!poiList) {
    req.error(400, "POIList is required.");
    return;
  }

  const existingTour = await SELECT.one.from(Tours).where({ ID: id });
  if (!existingTour) {
    req.error(404, `Tour with ID ${id} does not exist.`);
    return;
  }
  if (existingTour.createdBy !== req.user.id) {
    req.error(403, `You are not allowed to ${persist ? "update" : "preview"} tour ${id}.`);
    return;
  }

  let start;
  try {
    start = readTourStart(req.data);
  } catch (error) {
    req.error(error.status, error.message);
    return;
  }
  let aPois = poiList.split(";").filter(p => !!p);
  aPois = removeAdjacentDuplicates(aPois);
  // A start of its own already is the first of the two places.
  if (aPois.length < (start ? 1 : 2)) {
    req.error(400, "At least 2 POIs are required to create a tour.");
    return;
  }
  // Check the whole list first: every missing segment costs a Google request.
  if (aPois.length - 1 + (start ? 1 + start.returns : 0) > MAX_TOUR_SEGMENTS) {
    req.error(400, `A tour can contain at most ${MAX_TOUR_SEGMENTS} route segments.`);
    return;
  }
  let aPoiPairs = [];
  let aParkingSpots = await SELECT.from(ParkingSpots);
  let oParkingSpotsById = Object.create(null);
  aParkingSpots.forEach(p => {
    oParkingSpotsById[p.ID] = p;
  });
  let aStampBoxes = await SELECT.from(Stampboxes);
  let oStampBoxById = Object.create(null);
  aStampBoxes.forEach(box => {
    oStampBoxById[box.ID] = box;
  });
  const aUserStampings = await SELECT
    .from(Stampings)
    .columns('stamp_ID')
    .where(primaryVisits({ createdBy: req.user.id }));

  // Loop through all POI pairs and create the list of required pairs
  for (let i = 0; i < aPois.length - 1; i++) {
    aPoiPairs.push({ fromPoi: aPois[i], toPoi: aPois[i + 1] });
  }

  const fromPoiIds = [...new Set(aPoiPairs.map(pair => pair.fromPoi))];
  const toPoiIds = [...new Set(aPoiPairs.map(pair => pair.toPoi))];
  const wantedPairKeys = new Set(aPoiPairs.map(pair => `${pair.fromPoi}-${pair.toPoi}`));
  if (aPois.some(poi => !oStampBoxById[poi] && !oParkingSpotsById[poi])) {
    req.error(400, "The tour contains an unknown point of interest.");
    return;
  }
  if (wantedPairKeys.size !== aPoiPairs.length) {
    req.error(400, "A tour cannot contain the same route segment twice.");
    return;
  }

  // Step 1: Load applicable travel times for the given POI pairs
  let aTravelTimesWithPositionString = await SELECT
    .columns('ID', 'fromPoi', 'toPoi', 'durationSeconds', 'distanceMeters', 'travelMode', 'name', 'elevationLoss', 'elevationGain')
    .from(typedTravelTimes)
    .where({
      fromPoi: { in: fromPoiIds },
      toPoi: { in: toPoiIds }
    });
  aTravelTimesWithPositionString = aTravelTimesWithPositionString
    .filter(route => wantedPairKeys.has(`${route.fromPoi}-${route.toPoi}`))
    .filter(route => {
      // Enforce expected mode by POI type:
      // parking -> parking = drive, everything else = walk
      const isParkingToParking = !oStampBoxById[route.fromPoi] && !oStampBoxById[route.toPoi];
      return isParkingToParking ? isDriveTravelMode(route.travelMode) : !isDriveTravelMode(route.travelMode);
    });
  // A tour keeps its ways: a suggestion may have chosen a longer one to avoid a repeated path.
  const savedIds = new Set((await SELECT.from(Tour2TravelTime).columns('travelTime_ID').where({ tour_ID: id }))
    .map(link => link.travelTime_ID));
  aTravelTimesWithPositionString = getUniqueRoutes(aTravelTimesWithPositionString, savedIds);
  // The typed view intentionally omits the large geometry. Load only the
  // selected existing legs, so the update response can redraw the saved route.
  if (aTravelTimesWithPositionString.length) {
    const geometries = await SELECT.from(TravelTimes)
      .columns('ID', 'positionString', 'source')
      .where({ ID: { in: aTravelTimesWithPositionString.map(route => route.ID) } });
    const geometryById = new Map(geometries.map(route => [route.ID, route]));
    aTravelTimesWithPositionString = aTravelTimesWithPositionString.map(route => ({
      ...route,
      positionString: compactPositionString(geometryById.get(route.ID)?.positionString),
      source: geometryById.get(route.ID)?.source ?? null
    }));
  }

  // Step 2: Identify missing travel times
  // Create a set of POI pairs from the results for easier lookup
  let existingTravelTimes = new Set();
  aTravelTimesWithPositionString.forEach((entry) => {
    existingTravelTimes.add(`${entry.fromPoi}-${entry.toPoi}`);
  });

  // Prepare an array of POI pairs for which travel times are missing
  let aMissingTravelTimes = [];

  // Loop through all POI pairs and check if the travel time is already present
  aPoiPairs.forEach((pair) => {
    let pairKey = `${pair.fromPoi}-${pair.toPoi}`;
    if (!existingTravelTimes.has(pairKey)) {
      aMissingTravelTimes.push(pair);
    }
  });

  // Step 3: Calculate missing travel times
  let aNeededTravelTimes = [];
  const routeBudget = createRouteBudget();
  for (let pair of aMissingTravelTimes) {
    let fromPoi = oStampBoxById[pair.fromPoi];
    if (!fromPoi) {
      fromPoi = oParkingSpotsById[pair.fromPoi] || {};
      fromPoi.type = "parking"
    }

    let toPoi = oStampBoxById[pair.toPoi];
    if (!toPoi) {
      toPoi = oParkingSpotsById[pair.toPoi] || {};
      toPoi.type = "parking"
    }

    let travelMode = (toPoi.type === "parking" && fromPoi.type === "parking") ? "drive" : "walk";
    let calculatedTravelTime = await getTravelTimes(fromPoi, [toPoi], travelMode, routeBudget);
    if (routeBudget.failure) throw routeBudget.failure;
    calculatedTravelTime = calculatedTravelTime[0];
    // Add the calculated travel time to the array of needed travel times
    if (calculatedTravelTime) {
      aNeededTravelTimes.push(calculatedTravelTime);
    } else {
      break; // The tour cannot be saved, so do not pay for its other segments.
    }
  }
  let startLegs = [];
  if (start) {
    const stopOf = id => oStampBoxById[id] ?? oParkingSpotsById[id];
    try {
      startLegs = await buildStartLegs({
        tourId: id, start, first: stopOf(aPois[0]), last: stopOf(aPois.at(-1)),
        stored: await SELECT.one.from(TourStarts).where({ tour_ID: id }),
        distanceBetween: (a, b) => distanceInMeters(Number(a.latitude), Number(a.longitude), Number(b.latitude), Number(b.longitude)),
        calculateWalk: (from, to, connect) => calculateStartWalk(from, to, connect, routeBudget),
      });
    } catch (error) {
      if (!error.code?.startsWith?.('TOUR_START_')) throw error;
      return req.reject(error);
    }
  }
  // Persist newly calculated travel times only for update calls.
  if (aNeededTravelTimes.length > 0) {
    if (persist) {
      await INSERT(aNeededTravelTimes).into(TravelTimes);
    }
    aTravelTimesWithPositionString = aTravelTimesWithPositionString.concat(aNeededTravelTimes);
  }

  // Build ranked tour links from the requested POI sequence.
  let aTour2TravelTime = getRankedTour2TravelTimes(aTravelTimesWithPositionString, aPois, id);
  if (aTour2TravelTime.length !== aPois.length - 1) {
    req.error(422, `Unable to ${persist ? "update" : "preview"} tour ${id}: missing route segments for the requested POI list.`);
    return;
  }

  if (persist) {
    await DELETE.from(Tour2TravelTime).where({ tour_ID: id });
    if (aTour2TravelTime.length) await INSERT(aTour2TravelTime).into(Tour2TravelTime);
    await deleteTourStart(id);
    if (start) await INSERT(toStartRow(id, req.user.id, start, startLegs)).into(TourStarts);
  }

  const orderedTour2TravelTime = [...aTour2TravelTime].sort((a, b) => (a.rank || 0) - (b.rank || 0));
  const travelTimesById = new Map(aTravelTimesWithPositionString.map(tt => [tt.ID, tt]));
  const orderedTravelTimes = orderedTour2TravelTime.map(tt => travelTimesById.get(tt.travelTime_ID));
  if (orderedTravelTimes.some(tt => !tt)) {
    req.error(422, `Unable to ${persist ? "update" : "preview"} tour ${id}: inconsistent route segments for the requested POI list.`);
    return;
  }

  let distance = 0, duration = 0, stampCount = 0, newStampCountForUser = 0, idListTravelTimes = "";
  const summary = summarizeTourStamps(indexTourStampProgress(aStampBoxes,
    aUserStampings.map(visit => ({ ...visit, createdBy: req.user.id }))), aPois, req.user.id);
  stampCount = summary.stampCount;
  newStampCountForUser = summary.newStampCountForUser;

  for (let i = 0; i < orderedTravelTimes.length; i++) {
    const oTravelTime = orderedTravelTimes[i];
    const distanceMeters = parseInt(oTravelTime.distanceMeters, 10) || 0;
    const durationSeconds = parseInt(oTravelTime.durationSeconds, 10) || 0;
    const isDriveSegment = isDriveTravelMode(oTravelTime.travelMode);

    if (!isDriveSegment) {
      distance += distanceMeters;
    }
    duration += durationSeconds;

  }
  idListTravelTimes = orderedTour2TravelTime.map(tt => tt.travelTime_ID).join(";");

  let oTour = {
    ID: id,
    distance,
    duration,
    stampCount,
    idListTravelTimes,
    totalElevationGain: sumTourElevation(orderedTravelTimes, 'elevationGain', Math.trunc),
    totalElevationLoss: sumTourElevation(orderedTravelTimes, 'elevationLoss', Math.trunc)
  }
  if (persist) {
    await UPSERT(oTour).into(Tours);
  }

  if (persist) {
    const geometry = await SELECT.from(TravelTimes).columns('ID', 'positionString')
      .where({ ID: { in: orderedTravelTimes.map(edge => edge.ID) } });
    const byId = new Map(geometry.map(edge => [edge.ID, edge]));
    await UPDATE(Tours).set({ previewSvg: createTourPreview(orderedTravelTimes.map(edge => byId.get(edge.ID) || edge)) }).where({ ID: id });
  }
  oTour.idListTravelTimes = idListTravelTimes;
  oTour.newStampCountForUser = newStampCountForUser;
  oTour.path = orderedTour2TravelTime.map(link => ({
    ...link,
    travelTime: travelTimesById.get(link.travelTime_ID)
  }));
  if (start) {
    // Only for the answer to the owner; the stored tour and its totals do not contain the start.
    addStartToTotals(oTour, toStartRow(id, req.user.id, start, startLegs));
    delete oTour.elevationIncomplete;
    oTour.path = [startLegs[0], ...oTour.path, ...startLegs.slice(1)];
  }
  return oTour;

  function getRankedTour2TravelTimes(aRelevantTravelTimes, aPois, tourId) {
    let oRankMap = new Map();
    aRelevantTravelTimes.forEach((tt) => {
      oRankMap.set(`${tt.fromPoi};${tt.toPoi}`, tt);
    });

    let aTour2TravelTime = [];
    let rank = 0;
    for (let i = 0; i < aPois.length - 1; i++) {
      let fromPoi = aPois[i];
      let toPoi = aPois[i + 1];
      let tt = oRankMap.get(`${fromPoi};${toPoi}`);
      if (tt) {
        rank = rank + 512;
        aTour2TravelTime.push({
          travelTime_ID: tt.ID,
          tour_ID: tourId,
          rank: rank
        });
      }
    }
    return aTour2TravelTime;
  }
}

function removeAdjacentDuplicates(arr) {
  const result = [];

  for (let i = 0; i < arr.length; i++) {
    if (result.length === 0 || result[result.length - 1] !== arr[i]) {
      result.push(arr[i]);
    }
  }

  return result;
}

function getUniqueRoutes(routes, preferredIds = new Set()) {
  const uniqueRoutes = {};

  routes.forEach((route) => {
    const pairKey = `${route.fromPoi}-${route.toPoi}`;
    const duration = parseFloat(route.durationSeconds);

    // If the pair doesn't exist yet, or if the current route is preferred or has a smaller duration, update the entry
    const known = uniqueRoutes[pairKey];
    const preferred = preferredIds.has(route.ID) - preferredIds.has(known?.ID);
    if (!known || preferred > 0 || (preferred === 0 && duration < parseFloat(known.durationSeconds))) {
      uniqueRoutes[pairKey] = route;
    }
  });

  // Convert the result back to an array
  return Object.values(uniqueRoutes);
}

async function getTourByIdListTravelTimes(req) {
  let id = req.data.idListTravelTimes;
  if (!id) {
    return {};
  }
  const { TravelTimes, Stampboxes, Stampings } = cds.entities('hwb.db');
  const { typedTravelTimes } = getApiEntities(this) || {};
  if (!typedTravelTimes) {
    req.error(500, "Unable to resolve travel time view.");
    return;
  }

  let aPathIds = id.split(";").filter(Boolean);
  aPathIds.unshift("xx");

  const aTravelTimesWithPositionString = await SELECT
    .columns('ID', 'fromPoi', 'toPoi', 'toPoiType', 'durationSeconds', 'distanceMeters', 'travelMode', 'name')
    .where({ ID: { in: aPathIds } })
    .from(typedTravelTimes);

  const aStampBoxes = await SELECT.from(Stampboxes).columns('ID', 'number', 'stampType', 'catalogKey');
  const currentUser = req.user.id; // Get the current user ID
  const aStampingForUser = await SELECT.distinct.from(Stampings).columns('createdBy', 'stamp_ID')
    .where(primaryVisits({ createdBy: currentUser }));


  let distance = 0, duration = 0, stampCount = 0, newStampCountForUser = 0;
  const foundIds = new Set(aTravelTimesWithPositionString.map(route => route.ID));
  const missingIds = aPathIds.slice(1).filter(pathId => !foundIds.has(pathId));
  if (missingIds.length || !foundIds.size) {
    console.error(`Tour route is incomplete, missing segments: ${missingIds.length}`);
    return req.reject(404, 'Diese Tour ist nicht mehr vollständig: Mindestens ein Wegabschnitt fehlt.');
  }

  const summary = summarizeTourStamps(indexTourStampProgress(aStampBoxes, aStampingForUser),
    aTravelTimesWithPositionString.flatMap(leg => [leg.fromPoi, leg.toPoi]), currentUser);
  stampCount = summary.stampCount;
  newStampCountForUser = summary.newStampCountForUser;

  for (let i = 0; i < aTravelTimesWithPositionString.length; i++) {
    const oTravelTime = aTravelTimesWithPositionString[i];
    const distanceMeters = parseInt(oTravelTime.distanceMeters, 10) || 0;
    const durationSeconds = parseInt(oTravelTime.durationSeconds, 10) || 0;
    if (!isDriveTravelMode(oTravelTime.travelMode)) {
      distance += distanceMeters;
    }
    duration += durationSeconds;


    oTravelTime.id = oTravelTime.ID;
    aTravelTimesWithPositionString[i] = oTravelTime;
  }

  // sort path like requested
  let oTravelTimesById = {};
  const path = [];
  aTravelTimesWithPositionString.forEach(travelTime => {
    oTravelTimesById[travelTime.ID] = travelTime;
  });

  for (let i = 0; i < aPathIds.length; i++) {
    let id = aPathIds[i].replaceAll("'", "");
    if (oTravelTimesById[id]) {
      path.push(oTravelTimesById[id]);
    }
  }

  let result = await routingManager.addPositionStrings([{
    stampCount: stampCount ? stampCount : 0,
    newStampCountForUser: newStampCountForUser ? newStampCountForUser : 0,
    distance,
    duration,
    id,
    path
  }]);
  result = await addGroupDetailsToTours(cds.entities('hwb.db'), result, [req.user.id], req.user.id);
  return result[0];
}

async function searchHikingRoutes(req) {
  let params;
  try {
    params = tourAutomation.validateParameters(req.data);
  } catch (error) {
    return req.reject(400, error.message);
  }
  const requestedGroupUserIds = [...new Set([req.user.id,
    ...(params.groupFilterStampings || '').split(',').map(id => id.trim()).filter(Boolean)
  ])];
  if (requestedGroupUserIds.length > 20) return req.reject(400, 'A group can contain at most 20 people.');
  let groupUserIds = requestedGroupUserIds;
  let friendIds = [];
  if (requestedGroupUserIds.length > 1) {
    const members = (await resolveGroupMembers(cds.tx(req), requestedGroupUserIds)).filter(member => member.owner);
    const visible = new Set(await require('./community-safety').visibleUserIds(req, members.map(member => member.owner)));
    const kept = members.filter(member => visible.has(member.owner));
    groupUserIds = kept.map(member => member.id);
    friendIds = [...new Set(kept.map(member => member.owner))].filter(id => id !== req.user.id);
  }
  if (friendIds.length) {
    const accepted = new Set(await require('./community-safety').mutualFriendIds(req, friendIds));
    if (friendIds.some(id => !accepted.has(id))) {
      return req.reject(403, 'Only accepted friends can be included in route planning.');
    }
  }
  return planHikingRoutes.call(this, params, groupUserIds, req.user.id);
}

// Shared by the signed-in planner and the guest planner in the public service,
// which passes the api service as `this` and a guest ID without stampings.
async function planHikingRoutes(params, groupUserIds, currentUserId) {
  const db = cds.entities('hwb.db');
  // Load per request: changes to the graph and different users must never share stale results.
  const graph = await loadRouteGraph(db);
  const { stamps } = graph;
  const regularKeys = regularStampKeys(stamps);
  const stampings = currentUserId === GUEST_PLANNER_ID ? [] : (await SELECT.from(db.Stampings)
    .columns('stamp_ID', 'createdBy').where(primaryVisits({ createdBy: { in: groupUserIds } })))
    .concat(await groupBookletVisits(groupUserIds));
  const parking = await determineStartingParking.call(this, params, tourAutomation.FARTHER_PARKING_LIMIT);
  const plan = live => planWithLiveWays({ params, groupUserIds, currentUserId, db, graph, regularKeys, stampings, parking, live });
  if (!process.env.BROUTER_URL?.trim()) return plan(null);
  const budget = createRouteBudget();
  return withLiveWays({
    start: { latitude: Number(params.latitudeStart), longitude: Number(params.longitudeStart) },
    places: graph.places,
    distanceBetween: (a, b) => distanceInMeters(Number(a.latitude), Number(a.longitude), Number(b.latitude), Number(b.longitude)),
    calculate: (from, to, mode, options) => calculateRoute(from, to, mode, budget, { ...options, ownServerOnly: true, fromPosition: mode === 'drive' })
      .catch(error => console.warn('[brouter] Live way failed:', error.message)),
    toSegment: async (fromPoi, toPoi, mode, response) => {
      const row = toSegmentRow(fromPoi, toPoi, mode, response);
      const elevations = row && response.routes[0][routeElevations];
      // Without them Google would have to be asked.
      return elevations ? addElevationProfileToTravelTime(row, elevations) : row;
    },
  }, plan);
}

async function planWithLiveWays({ params, groupUserIds, currentUserId, db, graph, regularKeys, stampings, parking: nearest, live }) {
  const guest = currentUserId === GUEST_PLANNER_ID;
  const planWith = (edges, directDrive, starts = parking) => {
    const search = tourAutomation.createRouteSearch(edges, stampings, groupUserIds, currentUserId, regularKeys);
    return tourAutomation.planRounds(params, starts, async (searchParams, start) => {
      // A fully relaxed ladder runs many searches; yield between them so one
      // request cannot block the event loop for everyone else.
      await new Promise(setImmediate);
      return search({ ...searchParams, startId: start.NeighborsID });
    }, { guest, directDrive });
  };
  const parking = live ? await live.sortParking(nearest) : nearest;
  // While walks are still estimated, the chain of stored drives is good enough.
  const edges = live ? await live.shortenWalks(graph.edges, graph.isCalculated, async estimated =>
    (await planWith(estimated, async leg => ({ ...leg, ID: pairOf(leg) }))).candidates) : graph.edges;
  const directDrives = createDirectDrives(db, edges);
  // With BRouter only the search as it was, without added walks and with the parking spots by
  // beeline, may ask Google. This one uses its answers. It runs when BRouter misses a drive.
  let originalSearch;
  const directDrive = !process.env.BROUTER_URL?.trim() ? directDrives.calculate : async leg => {
    const drive = await directDrives.fromBRouter(leg);
    if (drive) return drive;
    originalSearch ??= planWith(graph.originalEdges, directDrives.calculate, nearest);
    await originalSearch;
    return directDrives.fromGoogle(leg);
  };
  const { candidates: found, attempt, searchLimited } = await planWith(edges, directDrive);
  let relaxation = null;
  if (attempt.stage) {
    relaxation = describeRelaxation(attempt, params, found[0], parking);
    // Info level shows how often the search relaxes; never log coordinates.
    console.info(`planHikingRoutes relaxed: stage ${attempt.stage} (${attempt.reasons.join(', ')})`);
  }
  let candidates = found;
  let drives = [];
  if (live && found.length) {
    const rows = await SELECT.from(db.TravelTimes).columns('ID', 'positionString')
      .where({ ID: { in: [...new Set(found.flatMap(route => route.path.map(edge => edge.ID)))] } });
    const positions = new Map([...rows, ...directDrives.rows.values(), ...live.segments.values()]
      .map(row => [row.ID, row.positionString]));
    const tripsOf = Promise.all(found.map(live.getDrives));
    candidates = await live.avoidRepeats(found, edge => positions.get(edge.ID), {
      maxDuration: attempt.maxDuration ?? params.maxDuration, maxDistance: attempt.maxDistance ?? params.maxDistance });
    drives = await tripsOf;
  }
  const ids = [...new Set(candidates.flatMap(route => route.path.map(edge => edge.ID)))];
  // Saving a suggestion refers to its segments by ID, so new ones are stored first.
  // Unused ones are kept as well: the next search must not calculate them again.
  await storeSegments(db, [...directDrives.rows.values(), ...live?.segments.values() ?? []]);
  const geometry = ids.length ? await SELECT.from(db.TravelTimes)
    .columns('ID', 'positionString', 'elevationGain', 'elevationLoss', 'source')
    .where({ ID: { in: ids } }) : [];
  const geometryById = new Map(
    geometry.map(edge => [edge.ID, { ...edge, positionString: compactPositionString(edge.positionString) }])
  );
  // Rounds start at the nearest parking spot. The trip there is not part of the
  // walking time, so the app tells far-away starts (e.g. Berlin) how far it is.
  const startParkingDistance = Math.round(Math.min(...parking.map(spot => distanceInMeters(
    Number(params.latitudeStart), Number(params.longitudeStart),
    Number(spot.latitude), Number(spot.longitude)))));
  return {
    results: candidates.map((route, index) => ({ ...drives[index], ...tourAutomation.toTourResult({
      ...route,
      path: route.path.map(edge => ({
        ...edge,
        elevationGain: geometryById.get(edge.ID)?.elevationGain ?? null,
        elevationLoss: geometryById.get(edge.ID)?.elevationLoss ?? null,
        source: geometryById.get(edge.ID)?.source ?? null,
      })),
    }, geometryById) })),
    searchLimited,
    startParkingDistance: Number.isFinite(startParkingDistance) ? startParkingDistance : null,
    relaxation,
  };
}

// All segments that end at a parking spot or stamp. Plain reads without joins and
// without the elevation, which only the chosen rounds need, take half the time.
async function loadRouteGraph(db) {
  const segments = await SELECT.from(db.TravelTimes)
    .columns('ID', 'fromPoi', 'toPoi', 'durationSeconds', 'distanceMeters', 'travelMode', 'source');
  const stamps = await SELECT.from(db.Stampboxes)
    .columns('ID', 'name', 'number', 'stampType', 'catalogKey', 'latitude', 'longitude');
  const spots = await SELECT.from(db.ParkingSpots).columns('ID', 'name', 'latitude', 'longitude');
  const targets = new Map([
    ...stamps.map(({ ID, name }) => [ID, { name, toPoiType: 'stamp' }]),
    ...spots.map(({ ID, name }) => [ID, { name, toPoiType: 'parking' }]),
  ]);
  const walks = new Map();
  const edges = [];
  for (const { source, ...segment } of segments) {
    const target = targets.get(segment.toPoi);
    if (!target) continue;
    const edge = { ...segment, ...target };
    if (edge.travelMode !== 'walk' || !(Number(edge.durationSeconds) > 0)) {
      edges.push(edge);
      continue;
    }
    const pair = pairOf(edge);
    if (!walks.has(pair)) walks.set(pair, { all: [], original: [] });
    walks.get(pair).all.push(edge);
    if (source !== 'osm') walks.get(pair).original.push(edge);
  }
  const isCalculated = edge => {
    const known = walks.get(pairOf(edge));
    // The search skips walks without a duration.
    return !known || known.all.length > known.original.length;
  };
  // BRouter adds walks: shorter ones, and longer ones around a repeated path. The search takes the
  // fastest, since a tour cannot use two ways between the same points.
  const hasBRouter = Boolean(process.env.BROUTER_URL?.trim());
  const chosen = [...walks.values()].flatMap(({ all, original }) =>
    (hasBRouter || all.length > original.length ? [all.reduce((best, edge) => (isFaster(edge, best) ? edge : best))] : all));
  return {
    edges: [...edges, ...chosen], stamps, isCalculated,
    // Without the walks that BRouter added to stored ones.
    originalEdges: [...edges, ...[...walks.values()].flatMap(({ all, original }) => (original.length ? original : all))],
    places: new Map([...stamps, ...spots].filter(hasCoordinates).map(place => [place.ID, place])),
  };
}

const pairOf = ({ fromPoi, toPoi }) => `${fromPoi}>${toPoi}`;

const findStoredDrive = (edges, { fromPoi, toPoi }) => edges
  .filter(edge => edge.fromPoi === fromPoi && edge.toPoi === toPoi && edge.travelMode === 'drive'
    && Number(edge.durationSeconds) > 0)
  .sort((a, b) => a.durationSeconds - b.durationSeconds)[0];

// Direct drives between two parking spots for one search: stored ones, or
// calculated on demand by BRouter, else by Google.
function createDirectDrives(db, edges) {
  const [brouter, google] = [createRouteBudget(), { ...createRouteBudget(), useBRouter: false }];
  // For BRouter the time is limit enough: used up requests would send other drives to Google.
  google.limit = Math.min(google.limit, MAX_DIRECT_DRIVES_PER_SEARCH);
  const rows = new Map();
  // Answers by pair, so that a second search repeats no request.
  const answers = { brouter: new Map(), google: new Map() };
  // Count the time spent waiting for routing requests.
  let waited = 0;
  let waiting = 0;
  let waitingSince = 0;
  let failures = 0;

  async function request({ fromPoi, toPoi, toPoiType, name }, budget) {
    const spots = await SELECT.from(db.ParkingSpots).columns('ID', 'latitude', 'longitude')
      .where({ ID: { in: [fromPoi, toPoi] } });
    const [from, to] = [fromPoi, toPoi].map(id => spots.find(spot => spot.ID === id));
    if (![from, to].every(hasCoordinates)) return null;
    if (waiting === 0) waitingSince = Date.now();
    const timeLeft = DIRECT_DRIVES_TIMEOUT_MS - waited - (Date.now() - waitingSince);
    if (timeLeft <= 0) return null;
    waiting += 1;
    let row = null;
    try {
      const calculate = timeout =>
        calculateRoute(from, to, 'drive', budget, { timeout, ownServerOnly: budget === brouter });
      // Leaves Google the other half when BRouter does not answer.
      row = toSegmentRow(fromPoi, toPoi, 'drive', budget === brouter
        ? await limited(Date.now() + Math.ceil(timeLeft / 2), calculate) : await calculate(timeLeft));
    } catch (error) {
      console.error('Direct drive for a tour suggestion failed:', error);
    } finally {
      waiting -= 1;
      if (waiting === 0) waited += Date.now() - waitingSince;
    }
    if (!row) {
      if (budget === google) failures += 1;
      return null;
    }
    rows.set(row.ID, row);
    const { positionString, ...edge } = row;
    return { ...edge, elevationGain: null, elevationLoss: null, name, toPoiType };
  }

  const fromGoogle = async leg => (await answers.google.get(pairOf(leg))) ?? null;
  const fromBRouter = async leg => {
    const stored = findStoredDrive(edges, leg);
    if (stored) return stored;
    const pair = pairOf(leg);
    if (!answers.brouter.has(pair)) answers.brouter.set(pair, brouter.useBRouter ? request(leg, brouter) : null);
    return answers.brouter.get(pair);
  };
  return {
    rows, fromBRouter, fromGoogle,
    async calculate(leg) {
      const drive = await fromBRouter(leg);
      if (drive) return drive;
      const pair = pairOf(leg);
      if (!answers.google.has(pair)) answers.google.set(pair,
        failures < MAX_ROUTE_FAILURES && hasRouteBudget(google) ? request(leg, google) : null);
      return fromGoogle(leg);
    },
  };
}

async function storeSegments(db, rows) {
  // Concurrent searches must acquire locks in the same order, regardless of response timing.
  if (rows.length) await UPSERT(rows.sort((a, b) => a.ID.localeCompare(b.ID))).into(db.TravelTimes);
}

function hasCoordinates(spot) {
  return [spot?.latitude, spot?.longitude].every(value =>
    value != null && String(value).trim() !== '' && Number.isFinite(Number(value)));
}

function toSegmentRow(fromPoi, toPoi, travelMode, response) {
  const route = response?.routes?.[0];
  const durationSeconds = Math.round(Number.parseFloat(route?.duration));
  const distanceMeters = Math.round(Number(route?.distanceMeters));
  const coordinates = route?.polyline?.geoJsonLinestring?.coordinates;
  if (!(durationSeconds > 0) || !(distanceMeters > 0) || !Array.isArray(coordinates) || coordinates.length < 2
    || !coordinates.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite))) return null;
  const positionString = mapPolyLineToPositionString(coordinates);
  // The ID follows from the content: the same answer never adds a second row, and
  // a changed one never alters a segment that saved tours use.
  const ID = uuidv5([fromPoi, toPoi, durationSeconds, distanceMeters, positionString].join('|'), DIRECT_DRIVE_NAMESPACE);
  return { ID, fromPoi, toPoi, durationSeconds, distanceMeters, travelMode, positionString,
    source: response.source ?? null };
}

// The relaxation a request actually ended with, with the real values the app shows.
function describeRelaxation(attempt, params, firstRoute, parking) {
  const startId = firstRoute?.path?.[0]?.fromPoi;
  const spot = parking.find((entry) => String(entry.NeighborsID) === String(startId));
  let startDistanceMeters = null;
  if (spot) {
    const meters = distanceInMeters(
      Number(params.latitudeStart), Number(params.longitudeStart),
      Number(spot.latitude), Number(spot.longitude)
    );
    if (Number.isFinite(meters)) startDistanceMeters = Math.round(meters);
  }
  return {
    stage: attempt.stage,
    reasons: attempt.reasons,
    maxDuration: attempt.maxDuration ?? params.maxDuration,
    minStampCount: attempt.minStampCount ?? params.minStampCount,
    startDistanceMeters,
  };
}

async function getRouteToStampFromPosition(req) {
  const db = cds.entities('hwb.db');
  const targetPoiId = typeof req.data?.stampId === 'string' ? req.data.stampId.trim() : '';
  const latitude = Number(req.data?.latitude);
  const longitude = Number(req.data?.longitude);

  if (!targetPoiId) {
    req.error(400, 'stampId is required.');
    return null;
  }

  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    req.error(400, 'latitude must be a valid number between -90 and 90.');
    return null;
  }

  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    req.error(400, 'longitude must be a valid number between -180 and 180.');
    return null;
  }

  let targetPoi = await SELECT.one
    .from(db.Stampboxes)
    .columns('ID', 'latitude', 'longitude')
    .where({ ID: targetPoiId });

  if (!targetPoi) {
    targetPoi = await SELECT.one
      .from(db.ParkingSpots)
      .columns('ID', 'latitude', 'longitude')
      .where({ ID: targetPoiId });
  }

  if (!targetPoi) {
    req.error(404, `Point of interest with ID ${targetPoiId} does not exist.`);
    return null;
  }

  const targetLatitude = Number(targetPoi.latitude);
  const targetLongitude = Number(targetPoi.longitude);
  if (targetPoi.latitude == null || targetPoi.longitude == null || !Number.isFinite(targetLatitude) || !Number.isFinite(targetLongitude)) {
    req.error(422, `Point of interest with ID ${targetPoiId} does not have coordinates.`);
    return null;
  }

  let route;
  try {
    route = await calculateRoute(
      { latitude, longitude },
      { latitude: targetLatitude, longitude: targetLongitude },
      'walk', undefined, { ownServerOnly: true }
    );
  } catch (error) {
    console.error('getRouteToStampFromPosition route calculation failed, using fallback:', error);
  }

  const routeResult = route?.routes?.[0];
  const fallbackRoute = buildFallbackRouteFromPosition(
    { latitude, longitude },
    { latitude: targetLatitude, longitude: targetLongitude }
  );
  const resolvedRoute = routeResult?.polyline?.geoJsonLinestring?.coordinates?.length
    ? routeResult
    : fallbackRoute;

  if (!resolvedRoute?.polyline?.geoJsonLinestring?.coordinates?.length) {
    req.error(502, 'No route found.');
    return null;
  }

  const isStraightLine = resolvedRoute === fallbackRoute;
  let elevationResult;
  // Elevation costs a Google request and says nothing about a walk along a straight line.
  if (!isStraightLine) {
    try {
      elevationResult = await addElevationProfileToTravelTime({
        positionString: mapPolyLineToPositionString(resolvedRoute.polyline.geoJsonLinestring.coordinates)
      }, resolvedRoute[routeElevations]);
    } catch (error) {
      // The route is still useful without elevation, so it is returned either way.
      if (!(error instanceof GoogleMapsBudgetExceeded)) {
        console.error('getRouteToStampFromPosition elevation calculation failed:', error);
      }
    }
  }

  const distanceMeters = Number.parseFloat(resolvedRoute.distanceMeters);
  const durationSeconds = Number.parseFloat(String(resolvedRoute.duration || '').replace(/s$/, ''));

  return {
    distanceMeters: Number.isFinite(distanceMeters) ? Math.round(distanceMeters) : 0,
    durationSeconds: Number.isFinite(durationSeconds) ? Math.round(durationSeconds) : 0,
    // null means unknown; 0 is a measured value.
    elevationGainMeters: roundedOrNull(elevationResult?.elevationGain),
    elevationLossMeters: roundedOrNull(elevationResult?.elevationLoss),
    source: isStraightLine ? null : route.source ?? null,
    isStraightLine
  };
}

/** Walk from or to the start of a tour. `connect` adds the start itself to the line or refuses it with null. */
async function calculateStartWalk(from, to, connect, routeBudget) {
  const response = await calculateRoute(from, to, 'walk', routeBudget, { ownServerOnly: true });
  if (!response && routeBudget.failure) throw routeBudget.failure;
  // No answer does not mean that there is no way.
  if (!response && (routeBudget.brouterFailures || !routeBudget.useBRouter)) {
    throw Object.assign(new Error('Der Weg von deiner Stecknadel lässt sich gerade nicht berechnen. Versuche es später noch einmal.'),
      { status: 503, code: 'TOUR_START_UNAVAILABLE' });
  }
  const route = response?.routes?.[0];
  const line = route?.polyline?.geoJsonLinestring?.coordinates;
  const connected = line?.length > 1 ? connect(line) : null;
  if (!connected) return null;
  const distanceMeters = Math.round(Number(route.distanceMeters) + connected.gap);
  const walk = {
    distanceMeters, durationSeconds: estimateWalkingDurationSeconds(distanceMeters),
    positionString: mapPolyLineToPositionString(connected.coordinates),
    elevationGain: null, elevationLoss: null, source: response.source ?? null,
  };
  // Like the route itself, the position only reaches Google without an own route server.
  if (route[routeElevations] || !process.env.BROUTER_URL?.trim()) {
    try {
      const { elevationGain, elevationLoss } = await addElevationProfileToTravelTime(
        { positionString: walk.positionString }, route[routeElevations]);
      Object.assign(walk, { elevationGain: elevationGain ?? null, elevationLoss: elevationLoss ?? null });
    } catch (error) {
      // The walk is still useful without elevation.
      if (!(error instanceof GoogleMapsBudgetExceeded)) console.error('Elevation of a tour start failed:', error.message);
    }
  }
  return walk;
}

function roundedOrNull(value) {
  return Number.isFinite(value) ? Math.round(value) : null;
}

function buildFallbackRouteFromPosition(pointA, pointB) {
  const distanceMeters = distanceInMeters(
    pointA.latitude,
    pointA.longitude,
    pointB.latitude,
    pointB.longitude
  );
  const durationSeconds = estimateWalkingDurationSeconds(distanceMeters);

  return {
    duration: `${durationSeconds}s`,
    distanceMeters: Math.round(distanceMeters),
    polyline: {
      geoJsonLinestring: {
        coordinates: buildInterpolatedCoordinates(pointA, pointB, 24)
      }
    }
  };
}

function buildInterpolatedCoordinates(pointA, pointB, sampleCount = 24) {
  const safeSampleCount = Math.max(2, Math.min(64, Math.floor(sampleCount)));
  const coordinates = [];

  for (let index = 0; index < safeSampleCount; index += 1) {
    const factor = safeSampleCount === 1 ? 0 : index / (safeSampleCount - 1);
    const latitude = pointA.latitude + (pointB.latitude - pointA.latitude) * factor;
    const longitude = pointA.longitude + (pointB.longitude - pointA.longitude) * factor;
    coordinates.push([longitude, latitude]);
  }

  return coordinates;
}

function estimateWalkingDurationSeconds(distanceMeters) {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) {
    return 0;
  }

  return Math.max(60, Math.round(distanceMeters * 0.9));
}

async function determineStartingParking(params, limit) {
  const { RouteCalculationRequest } = cds.entities('hwb.db');
  const { NeighborsCalculationRequestParking } = getApiEntities(this) || {};
  if (!NeighborsCalculationRequestParking) throw new Error('Unable to resolve parking view.');
  const ID = uuidv4();
  await INSERT.into(RouteCalculationRequest).entries({
    ID, latitude: params.latitudeStart, longitude: params.longitudeStart
  });
  try {
    // The view orders spots by distance, so a larger limit only reaches farther starts.
    return await SELECT.from(NeighborsCalculationRequestParking).where({ ID }).limit(limit);
  } finally {
    await DELETE.from(RouteCalculationRequest).where({ ID });
  }
}

/** Check if all expected routes are present */
async function getMissingTravelTimesCount(req) {
  const { n } = req.data
  const { missingTravelTimesCount } = await processTravelTimes.call(this, n, () => {});
  return missingTravelTimesCount;
}

/** calculate travel times to neighbors via maps api */
async function calculateTravelTimesNNearestNeighbors(req) {
  const { n } = req.data
  const routeBudget = createRouteBudget();
  const { actualUpdateCount } = await processTravelTimes.call(this, n, getTravelTimes, routeBudget);
  // With at least one new route, rejecting would roll back routes that are already paid for.
  if (!actualUpdateCount && routeBudget.failure) throw routeBudget.failure;
  return actualUpdateCount;
}

async function processTravelTimes(nearestNeighborsCount, processor, routeBudget) {
  const { Stampboxes, TravelTimes, ParkingSpots } = cds.entities('hwb.db')
  const { NeighborsStampStamp, NeighborsStampParking, NeighborsParkingStamp, NeighborsParkingParking } = getApiEntities(this) || {};
  if (!NeighborsStampStamp || !NeighborsStampParking || !NeighborsParkingStamp || !NeighborsParkingParking) {
    throw new Error("Unable to resolve neighbors views.");
  }
  let missingTravelTimesCount = 0;
  const destinations = new Map();
  for (const { fromPoi, toPoi } of await SELECT.from(TravelTimes).columns('fromPoi', 'toPoi')) {
    if (!destinations.has(fromPoi)) destinations.set(fromPoi, new Set());
    destinations.get(fromPoi).add(toPoi);
  }

  // fetch all stamps and iterate
  let aStampBoxes = await SELECT.from(Stampboxes);
  let actualUpdateCount = 0;

  for (let i = 0; i < aStampBoxes.length; i++) {
    if (routeBudget && !hasRouteBudget(routeBudget)) break;
    const box = aStampBoxes[i];
    const existingTargets = destinations.get(box.ID) ?? new Set();

    let aTravelTimesWalk = await getTravelTimesStampStamps(box, existingTargets);
    if (aTravelTimesWalk && aTravelTimesWalk.length) {
      await UPSERT(aTravelTimesWalk).into(TravelTimes);
      actualUpdateCount += aTravelTimesWalk.length;
    }

    aTravelTimesWalk = await getTravelTimesStampParkingSpaces(box, existingTargets);
    if (aTravelTimesWalk && aTravelTimesWalk.length) {
      await UPSERT(aTravelTimesWalk).into(TravelTimes);
      actualUpdateCount += aTravelTimesWalk.length;
    }

  }

  //repeat same for parking spaces
  // p -> s walk
  // p -> p drive

  // fetch all parking spaces and iterate
  let aParkingSpots = await SELECT.from(ParkingSpots);

  for (let i = 0; i < aParkingSpots.length; i++) {
    if (routeBudget && !hasRouteBudget(routeBudget)) break;
    const spot = aParkingSpots[i];
    const existingTargets = destinations.get(spot.ID) ?? new Set();

    let aTravelTimesWalk = await getTravelTimesParkingStamps(spot, existingTargets);

    if (aTravelTimesWalk && aTravelTimesWalk.length) {
      await UPSERT(aTravelTimesWalk).into(TravelTimes);
      actualUpdateCount += aTravelTimesWalk.length;
    }

    let aTravelTimesDrive = await getTravelTimesParkingParking(spot, existingTargets);
    if (aTravelTimesDrive && aTravelTimesDrive.length) {
      await UPSERT(aTravelTimesDrive).into(TravelTimes);
      actualUpdateCount += aTravelTimesDrive.length;
    }
  }

  return { missingTravelTimesCount, actualUpdateCount };

  async function getTravelTimesParkingParking(spot, existingTargets) {
    // get n nearest parking spaces
    let adjacentParkingSpots = await SELECT
      .from(NeighborsParkingParking)
      .where({ ID: spot.ID })
      .limit(nearestNeighborsCount);

    adjacentParkingSpots = adjacentParkingSpots.filter(s => !existingTargets.has(s.NeighborsID));
    missingTravelTimesCount += adjacentParkingSpots.length;

    // calculate travel time by car via maps api
    return processor(spot, adjacentParkingSpots, 'drive', routeBudget);
  }

  async function getTravelTimesParkingStamps(spot, existingTargets) {
    // get n nearest stamp neighbors
    let adjacentStamps = await SELECT
      .from(NeighborsParkingStamp)
      .where({ ID: spot.ID })
      .limit(nearestNeighborsCount);

    adjacentStamps = adjacentStamps.filter(s => !existingTargets.has(s.NeighborsID));
    missingTravelTimesCount += adjacentStamps.length;

    // calculate travel time by foot via maps api
    return processor(spot, adjacentStamps, 'walk', routeBudget);
  }

  async function getTravelTimesStampParkingSpaces(box, existingTargets) {
    let adjacentParkingSpots = await SELECT
      .from(NeighborsStampParking)
      .where({ ID: box.ID })
      .limit(nearestNeighborsCount);

    adjacentParkingSpots = adjacentParkingSpots.filter(s => !existingTargets.has(s.NeighborsID));
    missingTravelTimesCount += adjacentParkingSpots.length;
    // calculate travel time by foot via maps api
    return processor(box, adjacentParkingSpots, 'walk', routeBudget);
  }

  async function getTravelTimesStampStamps(box, existingTargets) {
    // // get neighbors within 10 km
    // let adjacentStamps = await SELECT
    //   .from(NeighborsStampStamp)
    //   .where({
    //     distanceKm: { '<=': 5 }, and: {
    //       ID: box.ID
    //     }
    //   });
    // get n nearest neighbors
    let adjacentStamps = await SELECT
      .from(NeighborsStampStamp)
      .where({ ID: box.ID })
      .limit(nearestNeighborsCount);

    adjacentStamps = adjacentStamps.filter(s => !existingTargets.has(s.NeighborsID));
    missingTravelTimesCount += adjacentStamps.length;

    return processor(box, adjacentStamps, 'walk', routeBudget);
  }
}

async function getTravelTimes(box, neighborPois, travelMode, routeBudget = createRouteBudget()) {
  const result = [];
  const elevationsByRow = new Map();
  for (const neighbor of neighborPois) {
    if (!hasRouteBudget(routeBudget)) break;
    if (!neighbor) {
      console.error("Neighbor is missing");
      continue;
    }
    if (neighbor.distanceKm == 0) {
      continue;
    }
    console.info(`Calculating Route from ${box.name}(${box.ID}) to ${neighbor.name}(${neighbor.ID})`);
    let oRoute;
    try {
      oRoute = await calculateRoute(box, neighbor, travelMode, routeBudget);
    } catch (error) {
      if (!(error instanceof GoogleMapsUnavailable)) throw error;
      // Google may refuse a single pair because of its coordinates; the next one can still work.
      if (error.invalidRequest && (routeBudget.refused += 1) < MAX_REFUSED_ROUTES) continue;
      routeBudget.failure = error;
      routeBudget.failures = error.invalidRequest ? MAX_ROUTE_FAILURES : routeBudget.failures + 1;
      continue;
    }
    if (oRoute) routeBudget.refused = 0;
    try {
      const route = oRoute?.routes?.[0];
      if (route) {
        const row = {
          ID: uuidv4(),
          fromPoi: box.ID,
          // In the neighbour views ID is the starting point.
          toPoi: neighbor.NeighborsID || neighbor.ID,
          durationSeconds: route.duration.split('s')[0],
          distanceMeters: route.distanceMeters,
          travelMode,
          source: oRoute.source ?? null,
          //Waypoint Route
          positionString: mapPolyLineToPositionString(route.polyline.geoJsonLinestring.coordinates)
        };
        result.push(row);
        if (route[routeElevations]) elevationsByRow.set(row, route[routeElevations]);
      } else if (oRoute) {
        console.error(`No route found from ${box.ID} to ${neighbor.NeighborsID || neighbor.ID}`);
      }
    } catch (error) {
      console.error("Error calculating route:", error);
    }
  }
  if (travelMode != "walk") return result;
  try {
    return await Promise.all(result.map(route => addElevationProfileToTravelTime(route, elevationsByRow.get(route)).catch(error => {
      if (error instanceof GoogleMapsBudgetExceeded) return route;
      throw error;
    })));
  } catch (error) {
    console.error("Elevation profile calculation failed:", error);
    return result;
  }
}

function mapPolyLineToPositionString(aCoordinates) {
  const raw = aCoordinates.map(coordinatePair => coordinatePair.concat([0]))
    .map(coordinatePair => coordinatePair.join(";"))
    .join(";");
  return compactPositionString(raw);
}

async function calculateRoute(pointA, pointB, travelMode, routeBudget = createRouteBudget(), { timeout = 0, ownServerOnly = false, fromPosition = false, alternative } = {}) {
  if (!pointA || !pointB) {
    throw new Error("Point A or B is missing");
  }
  if (!consumeRouteBudget(routeBudget)) return null;

  const signal = timeout ? AbortSignal.timeout(timeout) : undefined;
  // Leaves Google the other half when BRouter does not answer.
  const brouterSignal = timeout ? AbortSignal.timeout(ownServerOnly ? timeout : Math.ceil(timeout / 2)) : undefined;
  const mode = travelMode.toLowerCase();
  const walk = mode === 'walk';
  const points = [pointA, pointB].map(({ longitude, latitude }) => [Number(longitude), Number(latitude)]);
  let baseUrl;
  try {
    if (routeBudget.useBRouter) baseUrl = brouterUrl();
  } catch (error) {
    routeBudget.useBRouter = false;
    console.warn('[brouter]', error.message);
  }

  // A trip from the position of a user may start at the next road.
  const maxGap = fromPosition ? 1000 : 200;
  const getBRouter = async (option) => {
    const route = await fetchBRouterRoute(baseUrl, points, { walk, option, alternative, signal: brouterSignal });
    const coordinates = route?.polyline.geoJsonLinestring.coordinates;
    if (!walk && coordinates && ![coordinates[0], coordinates.at(-1)].every(([lon, lat], index) =>
      distanceInMeters(lat, lon, points[index][1], points[index][0]) <= maxGap)) return null;
    return route;
  };

  let result;
  if (baseUrl && (walk || mode === 'drive')) {
    try {
      // Some parking spots lie at a road that the map data shows as closed (deploy/brouter/README.md).
      const route = await getBRouter() || (!walk && (await getBRouter('use_restricted')
        // Its failure must not cost the attempt after it.
        .catch(error => { if (fromPosition) throw error; })
        || (!fromPosition && await getBRouter('use_offroad'))));
      if (route) result = { routes: [route], source: 'osm' };
      else console.info('[brouter] No usable route.');
      routeBudget.brouterFailures = 0;
    } catch (error) {
      // Do not wait for an unreachable BRouter again for every remaining route.
      routeBudget.brouterFailures += 1;
      if (routeBudget.brouterFailures >= MAX_ROUTE_FAILURES) routeBudget.useBRouter = false;
      console.warn('[brouter] Route failed:', error.message);
    }
  }

  // Whoever runs BRouter keeps the positions of users to themselves, even when it fails.
  if (!result && !signal?.aborted && !(ownServerOnly && process.env.BROUTER_URL?.trim())) {
    result = await calculateGoogleRoute(pointA, pointB, travelMode, routeBudget, signal);
  }

  if (walk) {
    for (const route of result?.routes || []) {
      route.duration = `${estimateWalkingDurationSeconds(Number(route.distanceMeters))}s`;
    }
  }
  return result ?? null;
}

async function calculateGoogleRoute(pointA, pointB, travelMode, routeBudget, signal) {
  if (!hasGoogleRouteBudget(routeBudget)) return null;
  const apiKey = googleMapsApiKey('Routes API');
  let deadlineListener;
  try {
    const reservation = reserveGoogleMapsRequest('computeRoutesEssentials');
    if (signal) {
      // The budget database can also take longer than the time left for this route.
      const deadline = new Promise(resolve => { deadlineListener = addAbortListener(signal, resolve); });
      await Promise.race([reservation, deadline]);
    } else {
      await reservation;
    }
  } catch (error) {
    if (!(error instanceof GoogleMapsBudgetExceeded)) throw error;
    routeBudget.monthlyLimitReached = true;
    routeBudget.failure = error;
    return null;
  } finally {
    deadlineListener?.[Symbol.dispose]();
  }
  if (signal?.aborted) return null;

  let body = {
    "origin": {
      "location": {
        "latLng": {
          "latitude": pointA.latitude,
          "longitude": pointA.longitude
        }
      }
    },
    "destination": {
      "location": {
        "latLng": {
          "latitude": pointB.latitude,
          "longitude": pointB.longitude
        }
      }
    },
    "travelMode": travelMode,
    "polylineQuality": "HIGH_QUALITY",
    "polylineEncoding": "GEO_JSON_LINESTRING",
    "computeAlternativeRoutes": false,
    "routeModifiers": {
      "avoidTolls": false,
      "avoidHighways": false,
      "avoidFerries": false,
      "avoidIndoor": false
    }
  };

  if (travelMode.toLowerCase() == 'drive') {
    body.routingPreference = "traffic_unaware";
  }

  // Without a route Google answers 200 and an empty object.
  return readGoogleMapsJson('Routes API', () => fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    "headers": {
      "accept": "*/*",
      "accept-language": "de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7",
      "content-type": "application/json",
      "sec-ch-ua": "\"Not A(Brand\";v=\"99\", \"Google Chrome\";v=\"121\", \"Chromium\";v=\"121\"",
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": "\"Windows\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "x-client-data": "CIq2yQEIpbbJAQipncoBCNr2ygEIkqHLAQiLq8wBCJ3+zAEIhaDNAQiD8M0BGPTJzQEYp+rNARjYhs4B",
      "x-goog-api-key": apiKey,
      "x-goog-fieldmask": "routes.duration,routes.distanceMeters,routes.polyline"
    },
    "body": JSON.stringify(body),
    "method": "POST",
    signal
  }));
}

function createRouteBudget() {
  return {
    requests: 0,
    useBRouter: Boolean(process.env.BROUTER_URL?.trim()),
    brouterFailures: 0,
    limit: configuredLimit('MAX_REQUESTS_PER_CALL', 1000),
    monthlyLimitReached: false,
    // Last Google failure, for callers that need the route.
    failure: null,
    failures: 0,
    refused: 0
  };
}

function hasRouteBudget(routeBudget) {
  return routeBudget.requests < routeBudget.limit && (routeBudget.useBRouter || hasGoogleRouteBudget(routeBudget));
}

function hasGoogleRouteBudget(routeBudget) {
  return !routeBudget.monthlyLimitReached && !routeBudget.failure?.misconfigured
    && routeBudget.failures < MAX_ROUTE_FAILURES;
}

function consumeRouteBudget(routeBudget) {
  if (!routeBudget) return true;
  if (!hasRouteBudget(routeBudget)) return false;

  routeBudget.requests += 1;
  return true;
}

async function addElevationToAllTravelTimes(req) {
  const { TravelTimes } = cds.entities('hwb.db');
  let aTravelTimes = await SELECT.from(TravelTimes).limit(250)
    .where({ elevationProfile: null, travelMode: "walk" });
  if (aTravelTimes.length == 0) {
    return "No TravelTimes without elevation profile found";
  }
  const aResults = [];
  let failure;
  const batchSize = 2;
  for (let offset = 0; offset < aTravelTimes.length; offset += batchSize) {
    const batch = aTravelTimes.slice(offset, offset + batchSize);
    const results = await Promise.all(batch.map(route => (
      addElevationProfileToTravelTime(route).catch(error => {
        if (!(error instanceof GoogleMapsBudgetExceeded || error instanceof GoogleMapsUnavailable)) throw error;
        failure = error;
        return null;
      })
    )));
    aResults.push(...results.filter(Boolean));
    if (results.includes(null)) break;
  }
  if (!aResults.length) throw failure;
  // persist the results
  await UPSERT(aResults).into(TravelTimes);
  return `Updated ${aResults.length} TravelTimes; Max 250${failure ? `. ${failure.message}` : ''}`;
}

function sampleElevationPoints(points) {
  const step = Math.max(1, Math.ceil(points.length / 128));
  return points.filter((_, index) => index % step === 0);
}

async function addElevationProfileToTravelTime(oTravelTime, elevations) {
  const samples = elevations ? sampleElevationPoints(elevations) : await fetchGoogleElevations(oTravelTime.positionString);
  if (!samples.length) return oTravelTime;

  let lastElevation = samples[0];
  let maxElevation = samples[0];
  let minElevation = samples[0];
  let elevationGain = 0;
  let elevationLoss = 0;
  samples.forEach(elevation => {
    if (elevation > maxElevation) {
      maxElevation = elevation;
    }
    if (elevation < minElevation) {
      minElevation = elevation;
    }
    // at least 1m difference
    if (elevation > lastElevation + 1 || elevation < lastElevation - 1) {
      if (elevation > lastElevation) {
        elevationGain += elevation - lastElevation;
      } else if (elevation < lastElevation) {
        elevationLoss += lastElevation - elevation;
      }
    }
    lastElevation = elevation;
  });

  oTravelTime.elevationGain = elevationGain;
  oTravelTime.elevationLoss = elevationLoss;
  oTravelTime.maxElevation = maxElevation;
  oTravelTime.minElevation = minElevation;
  oTravelTime.elevationProfile = samples.join(";");
  return oTravelTime;
}

async function fetchGoogleElevations(positionString) {
  const apiKey = googleMapsApiKey('Elevation API');
  await reserveGoogleMapsRequest('elevation');
  const locations = positionString.split(';0;');
  locations.pop();
  const sampled = sampleElevationPoints(locations).map(location => location.split(';').reverse().join(','));

  const result = await readGoogleMapsJson('Elevation API', () =>
    fetch(`https://maps.googleapis.com/maps/api/elevation/json?locations=${sampled.join('|')}&key=${apiKey}`));
  // This API reports errors with HTTP 200.
  if (result.status !== 'OK') {
    throw new GoogleMapsUnavailable('Elevation API', result.status, result.status === 'REQUEST_DENIED');
  }
  return result.results.map(location => location.elevation);
}

function normalizePlaceSearchQuery(value) {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function clampPlaceSearchLimit(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) {
    return PLACE_SEARCH_DEFAULT_LIMIT;
  }

  return Math.max(1, Math.min(PLACE_SEARCH_MAX_RESULTS, parsed));
}

function roundPlaceSearchBias(value, fallback, min, max) {
  const parsed = Number.parseFloat(String(value));
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  const clamped = Math.max(min, Math.min(max, parsed));
  return Number(clamped.toFixed(1)); // enforce 1 decimal everywhere
}

function buildPlaceSearchCacheKey(query, latitudeRounded, longitudeRounded) {
  return `${query}|${latitudeRounded.toFixed(1)}|${longitudeRounded.toFixed(1)}`;
}

/** Returns null for an unreadable entry, which is then fetched again. */
function parseCachedPlaceResults(payload) {
  try {
    const parsed = JSON.parse(payload);
    if (!Array.isArray(parsed)) {
      return null;
    }

    return parsed
      .map(place => ({
        placeId: typeof place?.placeId === 'string' ? place.placeId : '',
        name: typeof place?.name === 'string' ? place.name : '',
        formattedAddress: typeof place?.formattedAddress === 'string' ? place.formattedAddress : '',
        latitude: Number(place?.latitude),
        longitude: Number(place?.longitude),
        provider: 'google'
      }))
      .filter(place =>
        place.placeId &&
        place.name &&
        Number.isFinite(place.latitude) &&
        Number.isFinite(place.longitude)
      );
  } catch {
    return null;
  }
}

async function fetchPlacesFromGoogle({ query, latitude, longitude, limit }) {
  const apiKey = googleMapsApiKey('Places API');
  await reserveGoogleMapsRequest('placesTextSearchPro');
  const payload = await readGoogleMapsJson('Places API', () => fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
      "x-goog-fieldmask": "places.id,places.displayName,places.formattedAddress,places.location"
    },
    body: JSON.stringify({
      textQuery: query,
      languageCode: "de",
      regionCode: "DE",
      maxResultCount: limit,
      locationBias: {
        circle: {
          center: {
            latitude,
            longitude
          },
          radius: PLACE_SEARCH_BIAS_RADIUS_METERS
        }
      }
    })
  }));
  const places = Array.isArray(payload?.places) ? payload.places : [];

  return places
    .map(place => {
      const latitudeValue = Number(place?.location?.latitude);
      const longitudeValue = Number(place?.location?.longitude);
      const placeId = typeof place?.id === 'string' ? place.id.trim() : '';
      const name = typeof place?.displayName?.text === 'string' ? place.displayName.text.trim() : '';
      const formattedAddress =
        typeof place?.formattedAddress === 'string' ? place.formattedAddress.trim() : '';

      if (!placeId || !name || !Number.isFinite(latitudeValue) || !Number.isFinite(longitudeValue)) {
        return null;
      }

      return {
        placeId,
        name,
        formattedAddress,
        latitude: latitudeValue,
        longitude: longitudeValue,
        provider: 'google'
      };
    })
    .filter(Boolean);
}

async function searchPlacesByName(req) {
  const { PlaceSearchCache } = cds.entities('hwb.db');
  const queryInput = typeof req.data?.query === 'string' ? req.data.query : '';
  const normalizedQuery = normalizePlaceSearchQuery(queryInput);

  if (normalizedQuery.length < PLACE_SEARCH_MIN_QUERY_LENGTH) {
    return [];
  }

  const requestedLimit = clampPlaceSearchLimit(req.data?.limit);
  const latitudeRounded = roundPlaceSearchBias(
    req.data?.latitude,
    PLACE_SEARCH_DEFAULT_LATITUDE,
    -90,
    90
  );
  const longitudeRounded = roundPlaceSearchBias(
    req.data?.longitude,
    PLACE_SEARCH_DEFAULT_LONGITUDE,
    -180,
    180
  );
  const cacheKey = buildPlaceSearchCacheKey(normalizedQuery, latitudeRounded, longitudeRounded);

  try {
    const cacheEntry = await SELECT.one.from(PlaceSearchCache).where({ cacheKey });
    if (cacheEntry?.expiresAt && new Date(cacheEntry.expiresAt).getTime() > Date.now()) {
      const cachedResults = parseCachedPlaceResults(cacheEntry.payload);
      if (cachedResults) return cachedResults.filter(isInsideHarzRadius).slice(0, requestedLimit);
      console.error('searchPlacesByName ignores an unreadable cache entry');
    }
  } catch (error) {
    console.error('searchPlacesByName cache lookup failed', error);
  }

  // An outage is not the same as no result: it reaches the caller and is never cached.
  let places = await fetchPlacesFromGoogle({
    query: queryInput.trim(),
    latitude: latitudeRounded,
    longitude: longitudeRounded,
    limit: PLACE_SEARCH_MAX_RESULTS
  });

  const ttlMs = places.length > 0 ? PLACE_SEARCH_CACHE_TTL_HIT_MS : PLACE_SEARCH_CACHE_TTL_EMPTY_MS;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  try {
    await UPSERT.into(PlaceSearchCache).entries({
      cacheKey,
      queryNormalized: normalizedQuery,
      biasLatitudeRounded: latitudeRounded,
      biasLongitudeRounded: longitudeRounded,
      payload: JSON.stringify(places),
      expiresAt
    });
  } catch (error) {
    console.error('searchPlacesByName cache upsert failed', error);
  }

  places = places.filter(isInsideHarzRadius);
  return places.slice(0, requestedLimit);
}

function toRadians(value) {
  return (value * Math.PI) / 180;
}

function distanceInMeters(lat1, lon1, lat2, lon2) {
  const earthRadius = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) ** 2;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadius * c;
}

function isInsideHarzRadius(place) {
  const harzCenterLat = PLACE_SEARCH_DEFAULT_LATITUDE;
  const harzCenterLon = PLACE_SEARCH_DEFAULT_LONGITUDE;
  return distanceInMeters(
    harzCenterLat,
    harzCenterLon,
    place.latitude,
    place.longitude
  ) <= PLACE_SEARCH_BIAS_RADIUS_METERS;
}

async function stampForGroup(req) {
  const { Stampboxes, Stampings, Friendships } = cds.entities('hwb.db');
  const { sStampId, sGroupUserIds, bStampForUser } = req.data;
  const tx = cds.tx(req);
  const nowIso = new Date().toISOString();

  const requestedIds = typeof sGroupUserIds === 'string' ? sGroupUserIds.split(',') : [];
  const resolveMembers = async () => {
    const resolved = await resolveGroupMembers(tx, requestedIds);
    if (resolved.some(member => !member.owner)) {
      req.reject(409, 'Ein Heft in deiner Gruppe gibt es nicht mehr. Bitte lade die Gruppe neu.');
    }
    return resolved;
  };
  // Own booklets need no permission; those of friends need the same one as the friends themselves.
  const groupUserIds = [...new Set((await resolveMembers())
    .filter(member => !(member.booklet && member.owner === req.user.id))
    .map(member => member.owner))];

  const stampbox = await tx.run(
    SELECT.one.from(Stampboxes).columns('ID').where({ ID: sStampId })
  );
  if (!stampbox) {
    req.reject(404, `Stampbox with ID ${sStampId} does not exist.`);
  }

  const friendsAllowedToStamp = groupUserIds.length > 0
    ? await tx.run(
      SELECT
        .from(Friendships)
        .columns('fromUser_ID')
        .where({
          status: 'accepted',
          isAllowedToStampForFriend: true,
          toUser_ID: req.user.id,
          fromUser_ID: { in: groupUserIds }
        })
    )
    : [];
  const allowedFriendIds = new Set(
    friendsAllowedToStamp.map(friendship => friendship.fromUser_ID)
  );
  const unauthorizedFriendIds = groupUserIds.filter(userId => !allowedFriendIds.has(userId));

  if (unauthorizedFriendIds.length > 0) {
    req.reject(403, 'Not allowed to stamp for one or more requested users.');
  }

  if (!bStampForUser && !requestedIds.some(id => id.trim())) {
    req.reject(400, 'At least one group member or the current user is required.');
  }

  // Lock target profiles in a fixed order so a concurrent account takeover cannot
  // retire an ID between the permission check and the insert.
  const lockedIds = groupUserIds.filter(id => id !== req.user.id).sort();
  for (const id of lockedIds) {
    if (!await tx.run(SELECT.one.from('hwb.db.ExternalUsers').columns('ID').where({ ID: id }).forUpdate())) {
      req.reject(409, 'Ein Profil in deiner Gruppe hat sich geändert. Bitte lade die Gruppe neu.');
    }
  }
  if (lockedIds.length) {
    const stillAllowed = await tx.run(SELECT.from(Friendships).columns('fromUser_ID').where({
      status: 'accepted', isAllowedToStampForFriend: true, toUser_ID: req.user.id, fromUser_ID: { in: lockedIds } }));
    if (new Set(stillAllowed.map(row => row.fromUser_ID)).size !== lockedIds.length) {
      req.reject(403, 'Not allowed to stamp for one or more requested users.');
    }
  }

  // People's stamps land in their primary booklet. Read again under the locks: a booklet may
  // have been deleted or become primary in the meantime.
  const targets = new Map((await resolveMembers()).map(member => [member.id, member]));
  if (bStampForUser) targets.set(req.user.id, { id: req.user.id, owner: req.user.id });
  const primaryIds = await primaryBookletIds(tx, [...new Set([...targets.values()].map(target => target.owner))]);
  const isPerson = target => target.id === target.owner;
  const stampings = Array.from(targets.values(), target => ({
    ID: uuidv4(),
    stamp_ID: sStampId,
    booklet_ID: isPerson(target) ? primaryIds.get(target.owner) ?? null : target.booklet,
    createdBy: target.owner,
    visitedAt: nowIso
  }));
  const ownPrimary = primaryIds.get(req.user.id) ?? null;
  const isOwnVisit = visit => visit.createdBy === req.user.id && visit.booklet_ID === ownPrimary;

  await tx.run(INSERT.into(Stampings).entries(stampings));

  if (req.event !== 'stampForGroupWithFeedback') return 'ok';
  return JSON.stringify({
    eventId: uuidv4(),
    ownVisitIds: stampings.filter(isOwnVisit).map(visit => visit.ID),
    // Further own booklets count here, too: they are not part of the personal progress.
    friendVisitCount: stampings.filter(visit => !isOwnVisit(visit)).length,
  });
}

async function backfillMissingVisitedAt(req) {
  const { Stampings } = cds.entities('hwb.db');
  const stampingsMissingVisitedAt = await SELECT
    .from(Stampings)
    .columns('ID', 'createdAt')
    .where({ visitedAt: null });

  if (!stampingsMissingVisitedAt.length) {
    return 0;
  }

  let updatedCount = 0;
  for (const stamping of stampingsMissingVisitedAt) {
    const visitedAt = stamping.createdAt || new Date().toISOString();
    await UPDATE(Stampings)
      .set({ visitedAt })
      .where({ ID: stamping.ID });
    updatedCount += 1;
  }

  return updatedCount;
}

async function getStampFriendVisits(req) {
  const { Stampings, ExternalUsers } = cds.entities('hwb.db');
  const { MyFriends } = getApiEntities(this) || {};
  if (!MyFriends) {
    req.error(500, 'Unable to resolve friends view.');
    return JSON.stringify([]);
  }
  const { sStampId, sGroupUserIds } = req.data || {};

  if (!sStampId) {
    req.error(400, 'sStampId is required');
    return JSON.stringify([]);
  }

  const myAcceptedFriends = await SELECT
    .from(MyFriends)
    .where({
      createdBy: req.user.id,
      status: 'accepted'
    });
  const acceptedFriendIds = myAcceptedFriends
    .map(friend => friend.ID)
    .filter(Boolean);

  if (acceptedFriendIds.length === 0) {
    return JSON.stringify([]);
  }

  const requestedFriendIds = sGroupUserIds && sGroupUserIds.trim().length > 0
    ? sGroupUserIds.split(',').map(userId => userId.trim()).filter(Boolean)
    : acceptedFriendIds;
  const mutualFriendIds = new Set(await require('./community-safety').mutualFriendIds(req, requestedFriendIds));
  const allowedRequestedIds = requestedFriendIds.filter(userId => acceptedFriendIds.includes(userId) && mutualFriendIds.has(userId));

  if (allowedRequestedIds.length === 0) {
    return JSON.stringify([]);
  }

  const allStampings = await SELECT
    .from(Stampings)
    .where(primaryVisits({
      stamp_ID: sStampId,
      createdBy: { in: allowedRequestedIds }
    }));

  const latestByFriendId = new Map();
  for (const stamping of allStampings) {
    const friendId = stamping.createdBy;
    if (!friendId) {
      continue;
    }

    const current = latestByFriendId.get(friendId);
    const nextTime = stamping.visitedAt || stamping.createdAt;
    const currentTime = current ? (current.visitedAt || current.createdAt) : undefined;

    if (
      !current ||
      new Date(nextTime || 0).getTime() > new Date(currentTime || 0).getTime()
    ) {
      latestByFriendId.set(friendId, stamping);
    }
  }

  const friendIds = Array.from(latestByFriendId.keys());
  if (friendIds.length === 0) {
    return JSON.stringify([]);
  }

  const friendUsers = await SELECT
    .from(ExternalUsers)
    .columns('ID', 'name', 'picture')
    .where({ ID: { in: friendIds } });
  const userById = new Map(friendUsers.map(user => [user.ID, user]));

  const visits = Array.from(latestByFriendId.entries())
    .map(([friendId, stamping]) => {
      const user = userById.get(friendId);
      const timestamp = stamping.visitedAt || stamping.createdAt;

      return {
        friendId,
        name: user?.name || friendId,
        picture: user?.picture,
        stampingId: stamping.ID,
        visitedAt: stamping.visitedAt || null,
        createdAt: stamping.createdAt || null,
        timestamp: timestamp || null
      };
    })
    .sort((left, right) =>
      new Date(right.timestamp || 0).getTime() - new Date(left.timestamp || 0).getTime()
    );

  return JSON.stringify(visits);
}

async function getUsersProgress(req) {
  const { Stampings, Stampboxes } = cds.entities('hwb.db');
  const data = req.data || {};
  const csvIds = typeof data.sGroupUserIds === 'string'
    ? data.sGroupUserIds.split(',').map(id => id.trim()).filter(Boolean)
    : [];
  const arrayIds = Array.isArray(data.userIds)
    ? data.userIds.map(id => `${id}`.trim()).filter(Boolean)
    : [];
  // Strangers and pending requests are omitted silently; only self and mutual friends remain.
  const userIds = await require('./community-safety').visibleStampingOwnerIds(req, [...arrayIds, ...csvIds]);

  if (userIds.length === 0) {
    return JSON.stringify([]);
  }

  const stamps = await SELECT.from(Stampboxes).columns('ID', 'number', 'stampType', 'catalogKey');
  const visits = await SELECT.distinct.from(Stampings).columns('createdBy', 'stamp_ID')
    .where(primaryVisits({ createdBy: { in: userIds }, stamp_ID: { '!=': null } }));
  const { keys, visitedByUser } = indexTourStampProgress(stamps, visits);
  const totalCount = new Set(keys.values()).size;

  const progress = userIds.map(userId => {
    const visitedCount = visitedByUser.get(userId)?.size || 0;
    const completionPercent = totalCount > 0 ? Math.round((visitedCount / totalCount) * 100) : 0;

    return {
      userId,
      visitedCount,
      completionPercent
    };
  });

  return JSON.stringify(progress);
}

async function addIsAllowedToStampForFriend(aMyFriends, req) {
  if( !(aMyFriends.length && aMyFriends[0].ID)){
    return aMyFriends;
  }
  const { Friendships } = cds.entities('hwb.db');

  const aCanCurrentUserStampFor = await SELECT
    .from(Friendships)
    .where({ 
      toUser_ID: req.user.id,
      isAllowedToStampForFriend: true
    });
    const aCanStampForIds = aCanCurrentUserStampFor.map( f => f.fromUser_ID);

    for (let i = 0; i < aMyFriends.length; i++) {
      const oFriend = aMyFriends[i];
      oFriend.isAllowedToStampForFriend = aCanStampForIds.includes(oFriend.ID)
    }
    return aMyFriends;
}

module.exports.planHikingRoutes = planHikingRoutes;
module.exports.GUEST_PLANNER_ID = GUEST_PLANNER_ID;
