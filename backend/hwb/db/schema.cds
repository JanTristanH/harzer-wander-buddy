namespace hwb.db;

using {
    cuid,
    managed
} from '@sap/cds/common';

using { Attachments } from '@cap-js/attachments';

type User : String(255);

entity GoogleMapsUsage {
    key billingMonth : String(7);
    key sku          : String(32);
    requests         : Integer not null;
}

entity AppAnnouncements {
    key slot      : String(12);
    revision      : UUID not null;
    title         : String(80) not null;
    message       : String(500) not null;
    mode          : String(16) not null;
    platform      : String(8);
    targetVersion : String(32);
    storeUrl      : String(300);
}

// Server-controlled update prompts for installed native app versions.
entity AppUpdatePrompts : cuid, managed {
    title        : String(80) not null;
    message      : String(1000) not null;
    imageUrl     : String(500);
    actionUrl    : String(500) not null;
    actionLabel  : String(40);
    platform     : String(8) not null; // all | ios | android
    versionRange : String(200);        // empty = every version
    mode         : String(16) not null; // optional | required
    active       : Boolean default true;
}

entity BadgeProfiles {
    key userId : String(255);
    featured : LargeString;
    title : String(80);
    frame : String(80);
    selectionChanged : Boolean default false;
}

aspect PointOfInterest {
    longitude   : Double;
    latitude    : Double;
    name        : String(255);
    description : String(2048);
    image       : String(2048); //LargeBinary @Core.MediaType : 'image/png';
}

entity ExternalUsers : cuid {
    key ID                : String(255)        @assert.unique;
    email                 : String(255) @assert.unique;
    email_verified        : Boolean;
    family_name           : String(255);
    given_name            : String(255);
    name                  : String(255);
    nickname              : String(255);
    picture               : String(255);
    // Moderation of profile pictures (srv/profile-pictures.js). Others only see `picture`;
    // only the attachment in `pictureAttachment` is readable by other users.
    pictureAttachment        : UUID;
    pendingPicture           : String(255);
    pendingPictureAttachment : UUID;
    // SHA-256 of the submitted bytes; approval fails if they no longer match.
    pendingPictureHash       : String(64);
    pendingPictureSince      : Timestamp;
    // Last provider picture URL that was imported or tried; it is never imported again.
    providerPictureSource    : String(2048);
    // The person chose "no picture"; the login sync must not import one.
    pictureOptOut            : Boolean default false;
    sid                   : String(255);
    sub                   : String(255);
    onboardingCompleted   : Boolean default false;
    contentRestricted     : Boolean default false;
    updated_at_iso_string : String(255);
    updated_at            : Timestamp   @cds.on.insert: $now;
}

entity Attachments_local : Attachments {
    compressionProfile : String(100) @readonly;
    // Set when the image is submitted as profile picture; its content is immutable afterwards.
    submittedAt        : Timestamp @readonly;
    
}

@assert.integrity: false
@assert.unique.catalogKey: [catalogKey]
entity Stampboxes : cuid, PointOfInterest {
    virtual activeNotices  : LargeString;
    number                 : String(40); // to allow Sonderstempel via name
    stampType              : String(16) default 'regular';
    catalogKey             : String(160);
    themeKeys              : LargeString;
    sourceUrl              : String(2048);
    sourceCheckedAt        : Date;
    locationStatus         : String(24);
    availability           : String(24);
    identityStatus         : String(24);
    validFrom              : Timestamp;
    validTo                : Timestamp;
    orderBy                : String(40);
    heroImageUrl              : String(2048);
    imageCaption           : String(2048);
    isKidFriendly          : Boolean;
    isElderlyFriendly      : Boolean;
    isStrollerFriendly     : Boolean;
    hasVisited             : Boolean; /**populated by READ handler */
    hasToilet              : Boolean;
    hasFood                : Boolean;
    // parkingSpot            : Composition of many ParkingSpots
    //                              on parkingSpot.target = $self;
    myAdjacentStamp        : Composition of many AdjacentStamps
                                 on myAdjacentStamp.first = $self;
    targetForAdjacentStamp : Composition of many AdjacentStamps
                                 on targetForAdjacentStamp.second = $self;
    Stampings              : Composition of many Stampings
                                 on Stampings.stamp = $self;
    StampNotes             : Composition of many StampNotes
                                 on StampNotes.stamp = $self;
    // Additional own photos. The title photo stays in heroImageUrl/imageCaption for older clients.
    photos                 : Composition of many StampPhotos
                                 on photos.stamp = $self;

    // dummy fields
    groupFilterStampings   : String;
    groupSize              : Integer;
    totalGroupStampings    : Integer;
    stampedUserIds         : String;
    stampedUsers           : String;
}

// Own photos of a stamp location after its title photo, ordered by position (1 = first
// after the title). Written only through Stampboxes, see srv/stamp-photos.js.
entity StampPhotos : cuid {
    stamp    : Association to Stampboxes not null;
    position : Integer not null;
    url      : String(2048) not null;
    caption  : String(2048);
}

@assert.integrity: false
entity AdjacentStamps {
    key first  : Association to Stampboxes;
    key second : Association to Stampboxes;
}

@assert.integrity: false
entity ParkingSpots : cuid, PointOfInterest {
    // target             : Association to Stampboxes;
// hikingTime         : many {
//     to             : String(40);
//     seconds        : Integer;
//     fitnessScore   : Integer;
//     DistanceMeters : Integer;
//     Elevation      : Integer; //TODO choose fitting type
// //Waypoints gpx isch -> route zeigen
//}
}

entity RouteCalculationRequest : cuid {
    longitude : String(40);
    latitude  : String(40);
    createdAt : Timestamp @cds.on.insert: $now;
    createdBy : User      @cds.on.insert: $user;
}

entity PlaceSearchCache : managed {
    key cacheKey        : String(512);
    queryNormalized     : String(255);
    biasLatitudeRounded : Double;
    biasLongitudeRounded: Double;
    payload             : LargeString;
    expiresAt           : Timestamp;
}

@assert.integrity: false
@cds.autoexpose
entity TravelTimes : cuid {
    fromPoi          : UUID;
    toPoi            : UUID;
    durationSeconds  : Integer64;
    distanceMeters   : Integer64;
    travelMode       : String(128);
    positionString   : LargeString;
    elevationGain    : Double;
    elevationLoss    : Double;
    maxElevation     : Double;
    minElevation     : Double;
    elevationProfile : LargeString;
    // 'osm' for routes from BRouter: they must name OpenStreetMap. Empty for all others.
    source           : String(10);
    tours            : Association to many Tour2TravelTime
                           on tours.travelTime = $self;
}

// A hiker's own stamp booklets. Exactly one per user is the primary booklet, which counts
// for progress; see srv/stamp-booklets.js. Not to be confused with ThemeCollections.
@assert.unique.primary: [primaryOf]
entity StampBooklets : cuid {
    name      : String(60) not null;
    // The owner's ID while this is the primary booklet, otherwise null.
    primaryOf : User;
    createdAt : Timestamp @cds.on.insert: $now;
    createdBy : User      @cds.on.insert: $user;
}

@assert.integrity: true
entity Stampings : cuid {
    stamp     : Association to Stampboxes;
    // Null means the primary booklet: visits from before booklets existed.
    booklet   : Association to StampBooklets;
    visitedAt : Timestamp;
    createdAt : Timestamp @cds.on.insert: $now;
    createdBy : User      @cds.on.insert: $user;
}

@assert.integrity: true
entity StampNotes : cuid, managed {
    stamp : Association to Stampboxes;
    note  : String(500);
}

@cds.autoexpose
entity Tours : cuid, managed {
    previewSvg            : LargeString @readonly;
    /** Base64 WebP: simplified map with the route, served by GET /tour-preview/:ID.webp */
    previewImage          : LargeString @readonly;
    /** Content hash of previewImage; null until rendered, used as cache-busting URL version */
    previewImageVersion   : String(16) @readonly;
    name                  : String;
    /** distance in meters */
    distance              : Integer64;
    /** duration in seconds */
    duration              : Integer64;
    /** stamp count independent from users stamps */
    stampCount            : Int32;
    /** id list of travel times, can be used to describe the path of a tour */
    idListTravelTimes     : LargeString;
    /** path as many ranked travel times.
     *  Each travel time has a from and a to.
     *  To get the pois of this tour, we need to look at all n toPois and the first from POI.
     */
    totalElevationLoss    : Double;
    totalElevationGain    : Double;
    groupFilterStampings  : String; // dummy field to filter for group stampings
    AverageGroupStampings : Double; // dummy field to calculate average group stampings
    path                  : Association to many Tour2TravelTime
                                on path.tour = $self;
}

/** Freely chosen start of a tour, possibly a home address. Kept apart from Tours and TravelTimes,
 *  which others can read. Only its owner reads it, see srv/tour-start.js. */
entity TourStarts {
    key tour      : Association to Tours;
    createdBy     : User not null;
    latitude      : Double not null;
    longitude     : Double not null;
    /** totals of the walks from and to the start: meters and seconds */
    distance      : Integer64;
    duration      : Integer64;
    /** null when unknown for one of the walks */
    elevationGain : Double;
    elevationLoss : Double;
    /** JSON list of these walks in the format of a tour path */
    legs          : LargeString;
    /** the only stop, if the tour has no shared route segment that would name it */
    onlyStop      : String(36);
}

entity Tour2TravelTime @cds.autoexpose {
    key tour       : Association to Tours;
    key travelTime : Association to TravelTimes;
        rank       : Int16;
}

entity Friendships : cuid {
    fromUser  : Association to ExternalUsers;
    toUser    : Association to ExternalUsers;
    status    : String(20) default 'pending';
    isAllowedToStampForFriend: Boolean default false;
    createdBy : User @cds.on.insert: $user;
}

entity PendingFriendshipRequests : cuid {
    fromUser           : Association to ExternalUsers;
    toUser             : Association to ExternalUsers;
    outgoingFriendship : Association to Friendships;
}

// Input start any poi -> gps guess & Max driving time
// Check adjecent stamps -> could also be generic -> load eg 20 km radius/box -> salesman trump

// Not exposed via OData. Durable deletion queue and protection against token replay.
entity AccountDeletions {
    key subjectHash : String(64);
    pendingSubject  : String(255);
    provider : String(20);
    requestedAt     : Timestamp;
    lastAttemptAt   : Timestamp;
    completedAt     : Timestamp;
}

entity UserBlocks {
    key fromUser : User;
    key toUser   : User;
    createdAt    : Timestamp;
}
entity ContentReports : cuid, managed {
    targetUser : User;
    reason     : String(2000);
    status     : String(20) default 'open';
}

// Moderation decisions and the delivery of their reason by e-mail (srv/moderation-decisions.js).
// Never stores the recipient address, the reporter or the text of a report.
// `measure` and `deliveryStatus` are open lists: only `pending` rows are ever mailed.
entity ModerationDecisions : cuid {
    targetUser        : User;
    // Report behind the decision; empty for rejected profile pictures. No association, because
    // the report disappears with the reporter's account.
    reportId          : UUID;
    // account_moderated | picture_rejected | restriction_lifted (never mailed)
    // | no_action (never mailed, no reason)
    measure           : String(30);
    // Removed content, one entry per line, e.g. "Namen von 3 Touren".
    affected          : String(500);
    // account_moderated only: the account was already restricted, so this decision only kept it.
    restrictionExisted : Boolean default false;
    reason            : String(2000);
    decidedAt         : Timestamp;
    // Admin who decided; internal, never mailed or exported.
    decidedBy         : User;
    // pending | sent | failed | not_configured | not_required
    // | superseded (the restriction was lifted before the mail was delivered)
    deliveryStatus    : String(20);
    deliveryError     : String(40);
    attempts          : Integer default 0;
    firstAttemptAt    : Timestamp;
    lastAttemptAt     : Timestamp;
    nextAttemptAt     : Timestamp;
    sentAt            : Timestamp;
    providerMessageId : String(100);
}

// Proof of newsletter consent, see docs/newsletter-consent.md. One row per consent for one
// address; a withdrawal closes the row and a new consent adds another. Not exposed via OData:
// only the owner reads or changes it, through srv/newsletter-consent.js.
entity NewsletterConsents : cuid {
    userId      : User not null;
    email       : String(255) not null;
    textVersion : String(20) not null;
    grantedAt   : Timestamp not null;
    grantedIn   : String(20) not null; // onboarding | profile
    withdrawnAt : Timestamp;
    withdrawnIn : String(20);
}

// Private CAP-only identity mapping. Never grant Data API access.
@assert.unique.internalIdentity: [internalId]
entity AuthIdentities {
    key subject : String(36);
    internalId  : String(255) not null;
    proofReference : String(500) not null;
    linkedAt : Timestamp;
    revokedAt : Timestamp;
}

// Reports are private until an admin approves them. Only actions may mutate these.
entity StampNotices : cuid, managed {
    stamp       : Association to Stampboxes not null;
    kind        : String(20) not null;
    message     : String(2000) not null;
    status      : String(20) default 'pending';
    source      : String(20) default 'community';
    sourceUrl   : String(2048);
    sourceKey   : String(64);
    checkedAt   : Timestamp;
    reviewedAt  : Timestamp;
    reviewedBy  : User;
}

entity NoticeSyncState {
    key ID      : String(20);
    checkedAt   : Timestamp;
}


// Curated editions of booklets and named trails, separate from users' Tours.
@assert.unique.catalogEdition: [code, edition]
@assert.unique.activeBadge: [activeBadgeId]
entity ThemeCollections : cuid, managed {
    code                  : String(100) not null;
    edition               : String(80) not null;
    name                  : String(255) not null;
    kind                  : String(20) enum { booklet; trail; };
    sourceUrl             : String(2048);
    reviewedAt            : Date;
    rulesNote             : String(2048);
    badgeId               : String(40);
    activeBadgeId         : String(40);
    expectedStampCount    : Integer;
    minimumOptionalCount  : Integer default 0;
    regularVisitTarget    : Integer default 0;
    published             : Boolean default false;
    revision              : Integer default 1;
    entries               : Association to many ThemeStampLinks on entries.collection = $self;
}

@assert.integrity: true
entity ThemeStampLinks {
    key collection : Association to ThemeCollections;
    key stamp      : Association to Stampboxes;
    position       : Integer;
    required       : Boolean default true;
}
