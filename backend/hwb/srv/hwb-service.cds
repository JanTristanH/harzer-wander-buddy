using {hwb.db as db} from '../db/schema';

service api @(requires: 'authenticated-user') {

    @requires: 'admin'
    action publishAppAnnouncement(title : String, message : String, mode : String,
        platform : String, targetVersion : String, storeUrl : String) returns UUID;

    @requires: 'admin'
    action withdrawAppAnnouncement(revision : UUID);

    @readonly
    @requires: 'admin'
    entity AppUpdatePrompts as projection on db.AppUpdatePrompts;

    @requires: 'admin'
    action saveAppUpdatePrompt(ID : UUID, title : String, message : String, imageUrl : String,
        actionUrl : String, actionLabel : String, platform : String, versionRange : String,
        mode : String, active : Boolean) returns UUID;

    @requires: 'admin'
    action deleteAppUpdatePrompt(ID : UUID);

    type TourDetailPathItem {
        ID                  : UUID;
        id                  : String;
        fromPoi             : UUID;
        toPoi               : UUID;
        toPoiType           : String;
        durationSeconds     : Integer64;
        distanceMeters      : Integer64;
        travelMode          : String(128);
        name                : String;
        positionString      : LargeString;
        source              : String(10);
        order               : Integer;
    };

    type TourLinkItem {
        travelTime_ID       : UUID;
        tour_ID             : UUID;
        rank                : Integer;
        // ID already exists as travelTime_ID; duplicating it here collides
        // when CAP flattens structured types for SQL.
        travelTime          : {
            fromPoi         : UUID;
            toPoi           : UUID;
            positionString  : LargeString;
            travelMode      : String(128);
            durationSeconds : Integer64;
            distanceMeters  : Integer64;
            elevationGain   : Double;
            elevationLoss   : Double;
            source          : String(10);
        };
    };

    type TourDetailResponse {
        stampCount          : Integer;
        newStampCountForUser: Integer;
        distance            : Integer64;
        duration            : Integer64;
        id                  : String;
        groupSize           : Integer;
        AverageGroupStampings : Double;
        path                : many TourDetailPathItem;
    };

    type TourUpdateResponse {
        ID                  : UUID;
        distance            : Integer64;
        duration            : Integer64;
        stampCount          : Integer;
        newStampCountForUser: Integer;
        idListTravelTimes   : LargeString;
        totalElevationGain  : Double;
        totalElevationLoss  : Double;
        path                : many TourLinkItem;
    };

    type HikingRoutePathItem {
        travelTime : Association to TravelTimes;
        rank       : Integer;
    };

    type HikingRouteDrive {
        durationSeconds     : Integer64;
        distanceMeters      : Integer64;
    };

    type HikingRouteResult {
        // The drives from the start to the round and back, which its duration leaves out.
        // Missing when they are unknown.
        driveThere          : HikingRouteDrive;
        driveBack           : HikingRouteDrive;
        previewSvg          : LargeString;
        stampCount          : Integer;
        matchingStampCount  : Integer;
        newStampCountForUser: Integer;
        distance            : Integer64;
        duration            : Integer64;
        id                  : String;
        idListTravelTimes   : LargeString;
        totalElevationGain  : Double;
        totalElevationLoss  : Double;
        groupSize           : Integer;
        AverageGroupStampings : Double;
        path                : many HikingRoutePathItem;
    };

    type RouteToStampFromPositionResult {
        distanceMeters      : Integer64;
        durationSeconds     : Integer64;
        // null when unknown, always for a straight line.
        elevationGainMeters : Integer64;
        elevationLossMeters : Integer64;
        // 'osm' when the route comes from OpenStreetMap data.
        source              : String(10);
        // No walking route found: distance and duration describe the straight line.
        isStraightLine      : Boolean;
    };

    // What the search had to widen: to find rounds at all (ensureResult), or
    // farther starts because nearby rounds left the requested time unused.
    type HikingRouteRelaxation {
        stage              : Integer;
        reasons            : many String;
        // Values the relaxed search actually used, in seconds and count.
        maxDuration        : Integer;
        minStampCount      : Integer;
        // Straight-line meters from the start to the first proposal's start spot.
        startDistanceMeters : Integer;
    };

    type HikingRouteCalculationResponse {
        results              : many HikingRouteResult;
        searchLimited        : Boolean;
        // Straight-line meters from the start to the nearest parking spot.
        startParkingDistance : Integer;
        // Null when the nearest starts already gave suitable rounds.
        relaxation           : HikingRouteRelaxation;
    };

    type PlaceSearchResult {
        placeId          : String;
        name             : String;
        formattedAddress : String;
        latitude         : Double;
        longitude        : Double;
        provider         : String;
    };

    @readonly
    @requires: 'admin'
    entity StampNotices as projection on db.StampNotices;

    type StampNoticeReportCooldown { until : Timestamp; };
    function getStampNoticeReportCooldown(stampId : UUID) returns StampNoticeReportCooldown;
    action reportStampNotice(stampId : UUID, kind : String, message : String) returns UUID;
    @requires: 'admin'
    action reviewStampNotice(noticeId : UUID, status : String) returns String;
    // Preview and sync return JSON to include unmatched source entries.
    @requires: 'admin'
    action syncOfficialNotices(preview : Boolean) returns LargeString;

    @requires: 'admin'
    action initializeSpecialStamps(preview : Boolean) returns LargeString;

    type ImageCompressionResult {
        processed : Integer;
        compressed : Integer;
        skipped : Integer;
        failed : Integer;
        bytesBefore : Integer64;
        bytesAfter : Integer64;
        bytesSaved : Integer64;
        nextAfterId : UUID;
        hasMore : Boolean;
        maxDimension : Integer;
        quality : Integer;
        failedIds : many UUID;
    };

    type ThemeStampInput {
        stampId : UUID;
        required : Boolean;
    };
    type ThemeStampStatus {
        stampId : UUID;
        number : String;
        name : String;
        stampType : String;
        required : Boolean;
        visited : Boolean;
    };
    type ThemeCatalogItem {
        ID : UUID;
        code : String;
        edition : String;
        name : String;
        kind : String;
        badgeId : String;
        sourceUrl : String;
        rulesNote : String;
        expectedStampCount : Integer;
        collectedCount : Integer;
        requiredCount : Integer;
        requiredCollected : Integer;
        optionalCollected : Integer;
        minimumOptionalCount : Integer;
        regularVisitTarget : Integer;
        regularVisited : Integer;
        complete : Boolean;
        stamps : many ThemeStampStatus;
    };
    @readonly
    @restrict: [{ grant: 'READ', to: 'admin' }]
    entity ThemeCollections as projection on db.ThemeCollections;
    @readonly
    @restrict: [{ grant: 'READ', to: 'admin' }]
    entity ThemeStampLinks as projection on db.ThemeStampLinks;

    function getThemeCatalog() returns many ThemeCatalogItem;
    @requires: 'admin'
    function getThemeMappingReport() returns String;

    @requires: 'admin'
    action saveThemeCollection(ID : UUID, revision : Integer, code : String, edition : String,
        name : String, kind : String, badgeId : String, sourceUrl : String, reviewedAt : Date, rulesNote : String,
        expectedStampCount : Integer, minimumOptionalCount : Integer, regularVisitTarget : Integer,
        published : Boolean, entries : many ThemeStampInput) returns ThemeCollections;

    @requires: 'admin'
    action createSpecialStamp(catalogKey : String, number : String, name : String,
        latitude : Double, longitude : Double, sourceUrl : String,
        validFrom : Timestamp, validTo : Timestamp) returns Stampboxes;

    @requires: 'admin'
    action compressExistingImages(batchSize : Integer, afterId : UUID) returns ImageCompressionResult;

    @requires: 'admin'
    function calculateTravelTimesNNearestNeighbors(n : Integer)        returns Integer;

    @requires: 'admin'
    function getMissingTravelTimesCount(n : Integer)                   returns Integer;

    @requires: 'admin'
    function addElevationToAllTravelTimes()                            returns String;

    @requires: 'admin'
    action   DeleteSpotWithRoutes(SpotId : UUID)                       returns String;

    // An action, so that the search parameters travel in the request body.
    action   searchHikingRoutes(maxDepth : Integer,
                                maxDuration : Integer,
                                maxDistance : Integer,
                                minStampCount : Integer,
                                allowDriveInRoute : Boolean,
                                latitudeStart : String,
                                longitudeStart : String,
                                groupMode : String,
                                groupFilterStampings : String,
                                ensureResult : Boolean)                returns HikingRouteCalculationResponse;

    action   getRouteToStampFromPosition(stampId : UUID,
                                         latitude : Double,
                                         longitude : Double)                 returns RouteToStampFromPositionResult;

    function getTourByIdListTravelTimes(idListTravelTimes : String)    returns TourDetailResponse;
    // The start is a freely chosen place before the first stop. Without one, a stored start is removed.
    action   updateTourByPOIList(TourID : UUID, POIList : String,
                                 latitudeStart : Double, longitudeStart : Double,
                                 returnToStart : Boolean)              returns TourUpdateResponse;
    action   searchPlacesByName(query : String,
                                latitude : Double,
                                longitude : Double,
                                limit : Integer)                        returns many PlaceSearchResult;

    @requires: 'admin'
    function backfillMissingVisitedAt()                                returns Integer;

    @requires: 'admin'
    function updateOrderBy()                                           returns String;

    @cds.redirection.target
    @restrict: [
        {
            grant: 'READ',
            to   : 'authenticated-user'
        },
        {
            grant: '*',
            to   : 'admin'
        }
    ]
    entity Stampboxes                         as
        projection on db.Stampboxes {
            *,
            neighborStamps       : Association to many NeighborsStampStamp
                                        on neighborStamps.ID = $self.ID,
            neighborParking      : Association to many NeighborsStampParking
                                        on neighborParking.ID = $self.ID,
            '' as groupFilterStampings : String,
            0  as groupSize            : Integer,
            0  as totalGroupStampings  : Integer,
            0  as myVisitCount         : Integer, // visits of the current user, populated by READ handler
            '' as stampedUserIds       : String, // actually an array
            '' as stampedUsers         : String // actually an array
        };

    // Admins change photos by sending `photos` with a Stampboxes PATCH/POST.
    @readonly
    entity StampPhotos                        as projection on db.StampPhotos;

    @restrict: [
        {
            grant: 'READ',
            to   : 'authenticated-user'
        },
        {
            grant: '*',
            to   : 'admin'
        }
    ]
    entity ParkingSpots                       as
        projection on db.ParkingSpots {
            *,
            neighborStamps  : Association to many NeighborsParkingStamp
                                  on neighborStamps.ID = $self.ID,
            neighborParking : Association to many NeighborsParkingParking
                                  on neighborParking.ID = $self.ID
        };

    @readonly
    entity TravelTimes                        as projection on db.TravelTimes;

    @restrict: [
        {
            grant: 'READ',
            to   : 'authenticated-user'
        },
        {
            grant: 'UPDATE',
            where: 'ID = $user'
        }
    ]
    entity Users                              as
        projection on db.ExternalUsers {
            ID,
            name,
            picture,
            onboardingCompleted,
            // Own profile only: a new picture is waiting for review (see community-safety.js).
            false as pictureInReview : Boolean,
            false as isFriend : Boolean,
            '[]'  as roles    : String
        };

    @requires: 'admin'
    action searchAdminProfiles(term : String) returns many {
        ID : String; name : String; email : String;
    };
    @requires: 'admin'
    action getAdminRole(targetUser : String) returns {
        subject : String; email : String; enabled : Boolean;
    };
    @requires: 'admin'
    action setAdminRole(targetUser : String, subject : String, enabled : Boolean) returns {
        subject : String; email : String; enabled : Boolean;
    };

    @requires: 'admin'
    action moderateReportedUser(reportId : UUID, reason : String) returns String;
    // The mail exactly as the affected person reads it. Without `reportId`: rejected profile picture.
    type ModerationMailPreview {
        subject            : String;
        text               : LargeString;
        deliveryConfigured : Boolean;
    }
    @requires: 'admin'
    action previewModerationDecision(reportId : UUID, reason : String) returns ModerationMailPreview;
    @requires: 'admin'
    action retryModerationDecision(decisionId : UUID) returns String;
    @requires: 'admin'
    @readonly
    entity ModerationDecisions as projection on db.ModerationDecisions;
    // Accounts that must not publish. `email` lets an admin match a complaint sent by mail.
    @requires: 'admin'
    @readonly
    @cds.redirection.target: false
    entity RestrictedProfiles as select from db.ExternalUsers {
        key ID, name, email
    } where contentRestricted = true;
    // Ends the restriction set by moderateReportedUser; removed content is not restored.
    @requires: 'admin'
    action liftContentRestriction(targetUser : String, reason : String) returns String;
    @requires: 'admin'
    action closeReport(reportId : UUID) returns String;
    action reportUser(targetUser : String, reason : String) returns String;
    action blockUser(targetUser : String) returns String;
    action unblockUser(targetUser : String) returns String;
    @restrict: [{ grant: 'READ', where: 'fromUser = $user' }]
    @readonly
    entity MyBlocks as select from db.UserBlocks as b
        left join db.ExternalUsers as u on u.ID = b.toUser {
            key b.fromUser, key b.toUser, b.createdAt, u.name
        };
    @requires: 'admin'
    entity ContentReports as projection on db.ContentReports;
    // Profile pictures wait for approval before other users see them.
    @requires: 'admin'
    @readonly
    @cds.redirection.target: false
    entity PendingProfilePictures as select from db.ExternalUsers {
        key ID, name, picture, pendingPicture, pendingPictureHash, pendingPictureSince
    } where pendingPicture is not null;
    // `picture` and `hash` identify the reviewed version; a changed picture answers 409.
    @requires: 'admin'
    action reviewProfilePicture(userId : String, picture : String, hash : String, approve : Boolean, reason : String) returns String;

    action exportMyData() returns LargeString;
    action deleteMyAccount(confirmation : String, appleAuthorizationCode : String) returns String;

    // Own newsletter consent only. `text` is the wording the person agreed to, or the current
    // one while there is no consent. Granted does not mean that the address is confirmed.
    type NewsletterConsent {
        granted     : Boolean;
        grantedAt   : Timestamp;
        email       : String(255);
        textVersion : String(20);
        text        : String(1000);
    };
    function getNewsletterConsent() returns NewsletterConsent;
    // `email` and `textVersion` name what was on screen; a stale one answers 409.
    action grantNewsletterConsent(textVersion : String(20), email : String(255), place : String(20)) returns NewsletterConsent;
    action withdrawNewsletterConsent(place : String(20)) returns NewsletterConsent;

    function getCurrentUser()                                          returns Users;

    // Offer a pre-Supabase profile with the same verified e-mail address to a new login.
    type LegacyAccountCandidate {
        found             : Boolean;
        name              : String;
        picture           : String(255);
        stampCount        : Integer;
        tourCount         : Integer;
        friendCount       : Integer;
        currentStampCount : Integer;
        currentTourCount  : Integer;
    };
    function getLegacyAccountCandidate() returns LegacyAccountCandidate;
    action linkLegacyAccount()           returns String;

    @requires: 'authenticated-user'
    function getBadgeAlbum(userId: String) returns String;

    @requires: 'authenticated-user'
    action getStampingFeedback(visitIds: many UUID) returns String;

    @requires: 'authenticated-user'
    action saveBadgeProfile(featured: many String, title: String, frame: String) returns String;

    function getCurrentUserID()                                        returns Users;

    function getVersion()                                              returns String;

    function getServerInfo() returns {
        version: String;
        serverTime: Timestamp;
    };

    // READ is narrowed in srv/profile-pictures.js to own images and approved profile pictures
    // (admins: all). Submitted images cannot be changed.
    @restrict: [
        {
            grant: 'READ',
            to   : 'authenticated-user'
        },
        {
            grant: 'CREATE',
            to   : 'authenticated-user'
        },
        {
            grant: 'UPDATE',
            where: 'createdBy = $user'
        }
    ]
    entity Attachments                        as projection on db.Attachments_local;

    @restrict: [{
        grant: 'READ',
        where: 'createdBy = $user'
    }]
    entity MyFriends                          as
        projection on db.Friendships {
            toUser.ID                 as ID,
            toUser.name               as name,
            toUser.picture            as picture,
            createdBy                 as createdBy,
            ID                        as FriendshipID,
            status                    as status,
            true                      as isFriend : Boolean,
            isAllowedToStampForFriend as isAllowedToStampForMe,
            false                      as isAllowedToStampForFriend : Boolean
        };

    @cds.redirection.target
    @restrict: [
        {
            grant: 'READ',
            to   : 'authenticated-user',
            where: 'fromUser_ID = $user or toUser_ID = $user'
        },
        {
            grant: 'CREATE',
            to   : 'authenticated-user'
        },
        {
            grant: 'UPDATE',
            to   : 'authenticated-user',
            where: 'createdBy = $user'
        },
        {
            grant: 'DELETE',
            to   : 'authenticated-user',
            where: 'createdBy = $user'
        }
    ]
    entity Friendships                        as projection on db.Friendships;


    @restrict: [
        {grant: 'READ', where: 'fromUser_ID = $user or toUser_ID = $user'},
        {
            grant: 'DELETE',
            where: 'fromUser_ID = $user'
        }
    ]
    entity PendingFriendshipRequests          as projection on db.PendingFriendshipRequests;

    action   acceptPendingFriendshipRequest(FriendshipID : UUID)       returns String;

    @restrict: [{ grant: 'READ', where: 'createdBy = $user' }]
    @readonly
    entity RouteCalculationRequest            as projection on db.RouteCalculationRequest;

    @restrict: [
        {grant: 'READ'}, // Allow all authenticated users to read
        {
            grant: 'CREATE',
            to   : 'authenticated-user'
        },
        {
            grant: 'UPDATE',
            where: 'createdBy = $user'
        },
        {
            grant: 'DELETE',
            where: 'createdBy = $user'
        }
    ]
    entity Tours                              as
        projection on db.Tours {
            *,
            creator : Association to one Users
                          on creator.ID = $self.createdBy,
            '' as groupFilterStampings  : String,
            0  as AverageGroupStampings : Integer,
            0  as newStampCountForUser  : Integer,
            // Some walking segments have no elevation data: the totals are lower bounds.
            // Computed on read, not part of the database view.
            @readonly
            virtual null as elevationIncomplete : Boolean
        } excluding {
            // Served as a cacheable image by GET /tour-preview/:ID.webp instead.
            previewImage
        };

    // Can be a home address, so nobody else reads it, not even admins.
    @restrict: [{ grant: 'READ', where: 'createdBy = $user' }]
    @readonly
    entity TourStarts                         as
        projection on db.TourStarts {
            key tour.ID as tour_ID : UUID,
                createdBy,
                latitude,
                longitude,
                legs
        };

    // What others need to show a tour with a single stop: that stop, nothing about the start.
    @readonly
    entity TourSingleStops                    as
        projection on db.TourStarts {
            key tour.ID as tour_ID : UUID,
                onlyStop
        } where onlyStop is not null;

    @readonly
    entity AllPointsOfInterest                as
            select from Stampboxes {
                key ID,
                    longitude,
                    latitude,
                    name,
                    number as stampNumber,
                    orderBy,
                    heroImageUrl,
                    imageCaption,
                    description,
                    'stamp' as poiType   : String
            } where latitude is not null and longitude is not null
        union all
            select from ParkingSpots {
                key ID,
                    longitude,
                    latitude,
                    name,
                    ''        as stampNumber : String,
                    '999'     as orderBy,
                    ''        as heroImageUrl : String(2048),
                    ''        as imageCaption : String(2048),
                    description,
                    'parking' as poiType : String
            } where latitude is not null and longitude is not null;


    // READ is narrowed in srv/community-safety.js to the own visits and those of mutual
    // friends (admins: all). @restrict cannot express the friendship lookup.
    entity Stampings @(restrict: [
        {
            grant: 'READ',
            to   : 'authenticated-user'
        },
        {
            grant: 'CREATE',
            to   : 'authenticated-user'
        },
        {
            grant: 'UPDATE',
            where: 'createdBy = $user'
        },
        {
            grant: 'DELETE',
            where: 'createdBy = $user'
        }
    ])                                        as projection on db.Stampings;

    // Written only through the actions below.
    @readonly
    @restrict: [{
        grant: 'READ',
        where: 'createdBy = $user'
    }]
    entity StampBooklets                      as projection on db.StampBooklets;

    type StampBookletSummary {
        ID           : UUID;
        name         : String(60);
        isPrimary    : Boolean;
        visitedCount : Integer; // different regular stamps, as in getUsersProgress
        totalCount   : Integer;
        firstVisitAt : Timestamp;
        lastVisitAt  : Timestamp;
    }

    // Own booklets, or those of a mutual friend. The primary booklet comes first.
    // Further booklets of friends come without visit times.
    function getStampBooklets(userId : String)                         returns many StampBookletSummary;
    type GroupBooklet {
        ID           : UUID;
        name         : String(60);
        ownerId      : String;
        visitedCount : Integer;
        totalCount   : Integer;
    }

    // IDs of the stamps in one booklet of a mutual friend, without any visit data.
    function getFriendBookletStamps(userId : String, ID : UUID)        returns many String;

    // Further booklets, own and of mutual friends, that can join the hiking group. Wherever a
    // group is passed as a list of user IDs, `booklet:<ID>` names such a booklet.
    function getGroupBooklets()                                        returns many GroupBooklet;
    // The client chooses the ID, so a retry after a lost response creates no second booklet.
    action   createStampBooklet(ID : UUID, name : String, isPrimary : Boolean) returns UUID;
    action   renameStampBooklet(ID : UUID, name : String);
    action   setPrimaryStampBooklet(ID : UUID);
    // Deletes the stamps in the booklet as well. The primary booklet cannot be deleted.
    action   deleteStampBooklet(ID : UUID);

    entity StampNotes @(restrict: [
        {
            grant: 'READ',
            where: 'createdBy = $user'
        },
        {
            grant: 'CREATE',
            to   : 'authenticated-user'
        },
        {
            grant: 'UPDATE',
            where: 'createdBy = $user'
        },
        {
            grant: 'DELETE',
            where: 'createdBy = $user'
        }
    ])                                        as projection on db.StampNotes;

    type NoteSyncResult {
        conflict : Boolean;
        current  : {
            ID : UUID;
            stamp_ID : UUID;
            note : String(500);
            createdBy : String;
            createdAt : Timestamp;
            modifiedAt : Timestamp;
        };
    }
    @requires: 'authenticated-user'
    action syncStampNote(stampId : UUID, note : String(500), expectedId : UUID,
                         expectedModifiedAt : Timestamp, expectedNote : String(500)) returns NoteSyncResult;

    action   stampForGroup(sStampId : UUID, bStampForUser : Boolean, sGroupUserIds : String) returns String;
    @requires: 'authenticated-user'
    action stampForGroupWithFeedback(sStampId : UUID, bStampForUser : Boolean, sGroupUserIds : String) returns String;
    action   getStampFriendVisits(sStampId : UUID, sGroupUserIds : String) returns String;
    action   getUsersProgress(sGroupUserIds : String) returns String;

    // Entity only used internally to caculate NearestNeighbors to cut down on maps routing requests
    // TODO set up read restrictions from external
    entity NeighborsStampStamp                as
        select from db.Stampboxes as Stampboxes
        join db.Stampboxes as NeighborsBox
            on Stampboxes.ID != NeighborsBox.ID
              and Stampboxes.latitude is not null and Stampboxes.longitude is not null
              and NeighborsBox.latitude is not null and NeighborsBox.longitude is not null
        {
            key Stampboxes.ID,
            key NeighborsBox.ID     as NeighborsID,
                sourceStamp         : Association to one Stampboxes
                                          on sourceStamp.ID = $self.ID,
                neighborStamp       : Association to one Stampboxes
                                          on neighborStamp.ID = $self.NeighborsID,
                Stampboxes.number,
                NeighborsBox.number as NeighborsNumber,
                NeighborsBox.latitude,
                NeighborsBox.longitude,
                cast(
                    SQRT(
                        POW(
                            111.2 * (
                                NeighborsBox.latitude - Stampboxes.latitude
                            ), 2
                        )+POW(
                            111.2 * (
                                Stampboxes.longitude - NeighborsBox.longitude
                            ) * COS(
                                NeighborsBox.latitude / 57.3
                            ), 2
                        )
                    ) as                            Double
                )                   as distanceKm : Double

        }
        // where
        //     Stampboxes.ID = 'bebf5cd4-e427-4297-a490-0730968690c2'
        order by
            cast(
                $projection.distanceKm as Double
            ) asc;

    entity NeighborsStampParking              as
        select from db.Stampboxes as Stampboxes
        join db.ParkingSpots as Neighbors
            on Stampboxes.ID != Neighbors.ID
              and Stampboxes.latitude is not null and Stampboxes.longitude is not null
              and Neighbors.latitude is not null and Neighbors.longitude is not null
        {
            key Stampboxes.ID,
            key Neighbors.ID as NeighborsID,
                sourceStamp   : Association to one Stampboxes
                                    on sourceStamp.ID = $self.ID,
                neighborParking : Association to one ParkingSpots
                                    on neighborParking.ID = $self.NeighborsID,
                Stampboxes.number,
                Neighbors.latitude,
                Neighbors.longitude,
                SQRT(
                    POW(
                        111.2 * (
                            Neighbors.latitude - Stampboxes.latitude
                        ), 2
                    )+POW(
                        111.2 * (
                            Stampboxes.longitude - Neighbors.longitude
                        ) * COS(
                            Neighbors.latitude / 57.3
                        ), 2
                    )
                )            as distanceKm : Double

        }
        order by
            cast(
                $projection.distanceKm as Double
            ) asc;

    entity NeighborsParkingStamp              as
        select from db.ParkingSpots as Parking
        join db.Stampboxes as NeighborsBox
            on Parking.ID != NeighborsBox.ID
              and Parking.latitude is not null and Parking.longitude is not null
              and NeighborsBox.latitude is not null and NeighborsBox.longitude is not null
        {
            key Parking.ID,
            key NeighborsBox.ID     as NeighborsID,
                sourceParking       : Association to one ParkingSpots
                                          on sourceParking.ID = $self.ID,
                neighborStamp       : Association to one Stampboxes
                                          on neighborStamp.ID = $self.NeighborsID,
                NeighborsBox.number as NeighborsNumber,
                NeighborsBox.latitude,
                NeighborsBox.longitude,
                SQRT(
                    POW(
                        111.2 * (
                            NeighborsBox.latitude - Parking.latitude
                        ), 2
                    )+POW(
                        111.2 * (
                            Parking.longitude - NeighborsBox.longitude
                        ) * COS(
                            NeighborsBox.latitude / 57.3
                        ), 2
                    )
                )                   as distanceKm : Double

        }
        // where
        //     Stampboxes.ID = 'bebf5cd4-e427-4297-a490-0730968690c2'
        order by
            cast(
                $projection.distanceKm as Double
            ) asc;

    entity NeighborsParkingParking            as
        select from db.ParkingSpots as Parking
        join db.ParkingSpots as Neighbors
            on Parking.ID != Neighbors.ID
              and Parking.latitude is not null and Parking.longitude is not null
              and Neighbors.latitude is not null and Neighbors.longitude is not null
        {
            key Parking.ID,
            key Neighbors.ID as NeighborsID,
                sourceParking : Association to one ParkingSpots
                                    on sourceParking.ID = $self.ID,
                neighborParking : Association to one ParkingSpots
                                    on neighborParking.ID = $self.NeighborsID,
                Neighbors.latitude,
                Neighbors.longitude,
                SQRT(
                    POW(
                        111.2 * (
                            Neighbors.latitude - Parking.latitude
                        ), 2
                    )+POW(
                        111.2 * (
                            Parking.longitude - Neighbors.longitude
                        ) * COS(
                            Neighbors.latitude / 57.3
                        ), 2
                    )
                )            as distanceKm : Double

        }
        order by
            cast(
                $projection.distanceKm as Double
            ) asc;

    // Joins start positions of route searches; only read internally.
    @requires: 'admin'
    entity NeighborsCalculationRequestParking as
        select from db.RouteCalculationRequest as CalculationRequest
        join db.ParkingSpots as Neighbors
            on CalculationRequest.ID != Neighbors.ID
        {
            key CalculationRequest.ID,
            key Neighbors.ID as NeighborsID,
                cast(
                    CalculationRequest.longitude as             Double
                )            as CalculationRequestLongitude,
                cast(
                    CalculationRequest.latitude as              Double
                )            as CalculationRequestLatitude,
                Neighbors.latitude,
                Neighbors.longitude,
                SQRT(
                    POW(
                        111.2 * (
                            cast(
                                Neighbors.latitude as           Double
                            )-cast(
                                CalculationRequest.latitude as  Double
                            )
                        ), 2
                    )+POW(
                        111.2 * (
                            cast(
                                CalculationRequest.longitude as Double
                            )-cast(
                                Neighbors.longitude as          Double
                            )
                        ) * COS(
                            cast(
                                Neighbors.latitude as           Double
                            ) / 57.3
                        ), 2
                    )
                )            as distanceKm :                    Double

        }
        order by
            cast(
                $projection.distanceKm as Double
            ) asc;


    @requires: 'admin'
    entity tree                               as
            select from db.TravelTimes as TravelTimes {
                    fromPoi,
                    toPoi,
                key ID,
                    fromPoi as rootPoiID
            }
        union all
            select from db.TravelTimes as TravelTimes
            inner join db.TravelTimes as tree
                on TravelTimes.toPoi = tree.fromPoi
            {
                    tree.fromPoi,
                    tree.toPoi,
                key tree.ID,
                    '' as rootPoiID

            };

    @requires: 'admin'
    entity treeFilter                         as projection on api.tree;

    @readonly
    entity typedTravelTimes                   as
            select from db.TravelTimes as TravelTimes
            join api.ParkingSpots as ParkingSpots
                on TravelTimes.toPoi = ParkingSpots.ID
            //    where ParkingSpots.ID is not null
            {
                key TravelTimes.ID,
                    TravelTimes.fromPoi,
                    TravelTimes.toPoi,
                    TravelTimes.durationSeconds,
                    TravelTimes.distanceMeters,
                    TravelTimes.travelMode,
                    TravelTimes.elevationGain,
                    TravelTimes.elevationLoss,
                    ParkingSpots.name,
                    'parking' as toPoiType : String
            }
        union all
            select from db.TravelTimes as TravelTimes
            join api.Stampboxes as Stampboxes
                on TravelTimes.toPoi = Stampboxes.ID
            {
                key TravelTimes.ID,
                    TravelTimes.fromPoi,
                    TravelTimes.toPoi,
                    TravelTimes.durationSeconds,
                    TravelTimes.distanceMeters,
                    TravelTimes.travelMode,
                    TravelTimes.elevationGain,
                    TravelTimes.elevationLoss,
                    Stampboxes.name,
                    'stamp' as toPoiType   : String
            };
//    union all
//    select from db.TravelTimes as TravelTimes
//    where not exists (select from api.ParkingSpots as p where p.ID = TravelTimes.toPoi)
//    and not exists (select from api.Stampboxes as s where s.ID = TravelTimes.toPoi) {
//        key TravelTimes.ID,
//        TravelTimes.fromPoi,
//        TravelTimes.toPoi,
//        TravelTimes.durationSeconds,
//        TravelTimes.distanceMeters,
//        TravelTimes.travelMode,
//        'unknown' as toPoiType: String
//    };

}

@impl: './public.js'
service public @(requires: 'any') {
    // Lets guests plan a first solo round during onboarding. Saving it still
    // requires an account; the handler limits parallel and per-minute searches
    // for all guests of a server process together.
    action searchGuestHikingRoutes(maxDuration : Integer,
                                   maxDistance : Integer,
                                   minStampCount : Integer,
                                   latitudeStart : String,
                                   longitudeStart : String,
                                   ensureResult : Boolean) returns api.HikingRouteCalculationResponse;

    @readonly
    entity AppAnnouncements as projection on db.AppAnnouncements;

    // Only published prompts and no author fields.
    @readonly
    entity AppUpdatePrompts as projection on db.AppUpdatePrompts {
        ID, title, message, imageUrl, actionUrl, actionLabel,
        platform, versionRange, mode, modifiedAt
    } where active = true;

    @readonly
    entity Stampboxes as
        projection on db.Stampboxes {
            ID,
            number,
            stampType,
            catalogKey,
            themeKeys,
            sourceUrl,
            sourceCheckedAt,
            locationStatus,
            availability,
            identityStatus,
            orderBy,
            name,
            description,
            activeNotices,
            heroImageUrl,
            image,
            imageCaption,
            validFrom,
            validTo,
            latitude,
            longitude,
            false as hasVisited         : Boolean,
            0     as totalGroupStampings: Integer,
            ''    as stampedUsers       : String,
            ''    as stampedUserIds     : String
        };

    @readonly
    entity StampPhotos as projection on db.StampPhotos;

    @readonly
    entity ParkingSpots as
        projection on db.ParkingSpots {
            ID,
            name,
            description,
            image,
            latitude,
            longitude
        };
}
