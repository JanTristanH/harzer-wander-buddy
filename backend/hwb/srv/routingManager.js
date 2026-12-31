const cds = require('@sap/cds/lib')
const { compactPositionString } = require('./route-geometry')

async function loadSubTree(ID) {
    const visited = new Set(); // A set to keep track of visited nodes

    return new Promise(async (resolve, reject) => {
        try {
            const initialRecords = await cds.run(SELECT.from('hwb_db_TravelTimes').where({ fromPoi: ID }));

            async function fetchSubTree(records) {
                if (records.length === 0) {
                    // Termination condition: No more records to process
                    return;
                }

                console.log('Processing records:', records); // For debugging
                const promises = [];

                for (let record of records) {
                    // Check if the node has already been visited
                    if (visited.has(record.toPoi)) {
                        continue; // Skip this record if it has been visited
                    }
                    visited.add(record.toPoi); // Mark this node as visited

                    const childRecordsPromise = cds.run(SELECT.from('hwb_db_TravelTimes').where({ fromPoi: record.toPoi }))
                        .then(childRecords => {
                            console.log('Child records for', record.toPoi, ':', childRecords); // For debugging
                            record.children = childRecords;
                            return fetchSubTree(childRecords); // Recursive call
                        });

                    promises.push(childRecordsPromise);
                }

                return Promise.all(promises);
            }

            await fetchSubTree(initialRecords);
            resolve(initialRecords);
        } catch (error) {
            console.error('Error in loadSubTree:', error); // For debugging
            reject(error);
        }
    });
}

async function calculateHikingRoutes(calculationParamsOuter, aTravelTimes, aStampsDoneByUser, regularKeys = new Map()) {
    const collected = new Set(aStampsDoneByUser.map(id => regularKeys.get(id)).filter(Boolean));
    // Create an adjacency list where each edge is directional
    const adjacencyList = new Map();
    aTravelTimes.forEach(edge => {
        if (!adjacencyList.has(edge.fromPoi)) {
            adjacencyList.set(edge.fromPoi, []);
        }
        adjacencyList.get(edge.fromPoi).push(edge);
    });

    const routes = [];
    const pathPoiIds = new Set([calculationParamsOuter.startId]);

    const dfs = (poi, path, duration, distance, depth, stampCount, canDrive, calculationParamsInner) => {
        if (duration > calculationParamsInner.maxDuration ||
            distance > calculationParamsInner.maxDistance ||
            depth > calculationParamsInner.maxDepth) {
            return;
        }
        if (poi === calculationParamsInner.startId && calculationParamsInner.pathLengthSinceCar > 1) {
            if (stampCount >= calculationParamsOuter.minStampCount) {
                routes.push({ path: path.slice(), stampCount, distance, duration });
            }
            if (!calculationParamsInner.allowDriveInRoute) {
                return;
            }
            canDrive = true; //we are again at out parking spot and can drive again
        }

        const neighbors = adjacencyList.get(poi);
        if (!!neighbors) {
            neighbors.forEach(neighbor => {
                const alreadyInPath = pathPoiIds.has(neighbor.toPoi);
                if (!alreadyInPath || neighbor.toPoi === calculationParamsInner.startId) {
                    let newDistance = distance;
                    let newStampCount = stampCount;
                    let nextCanDrive = canDrive;

                    let calculationParamsInnerClone = { ...calculationParamsInner };
                    // Increment distance only if travel mode is not 'drive'
                    if (String(neighbor.travelMode).toLowerCase() !== 'drive') {
                        newDistance += parseInt(neighbor.distanceMeters);
                    } else if (calculationParamsInner.allowDriveInRoute && canDrive
                        && poi === calculationParamsInner.startId) {
                        //update car location to new parking space
                        calculationParamsInnerClone.startId = neighbor.toPoi;
                        calculationParamsInnerClone.pathLengthSinceCar = 0;
                        nextCanDrive = false;
                    } else {
                        // can not drive as car is parked at other space.
                        // Path invalid and return
                        return;
                    }
                    calculationParamsInnerClone.pathLengthSinceCar++;

                    // Increment stamp count if poi is of type 'stamp'
                    if (regularKeys.has(neighbor.toPoi)
                        && !path.some(p => regularKeys.get(p.poi) === regularKeys.get(neighbor.toPoi))
                        && !collected.has(regularKeys.get(neighbor.toPoi))) {
                        newStampCount++;
                    }

                    path.push({
                        poi: neighbor.toPoi,
                        id: neighbor.ID,
                        name: neighbor.name,
                        toPoiType: neighbor.toPoiType,
                        travelMode: neighbor.travelMode,
                        duration: neighbor.durationSeconds,
                        distance: neighbor.distanceMeters
                    });
                    if (!alreadyInPath) pathPoiIds.add(neighbor.toPoi);
                    dfs(neighbor.toPoi,
                        path,
                        duration + parseInt(neighbor.durationSeconds),
                        newDistance,
                        depth + 1,
                        newStampCount,
                        nextCanDrive,
                        calculationParamsInnerClone);
                    path.pop();
                    if (!alreadyInPath) pathPoiIds.delete(neighbor.toPoi);
                }
            });
        }

    };

    const initialParams = { ...calculationParamsOuter, pathLengthSinceCar: 1 };
    dfs(calculationParamsOuter.startId, [{ poi: calculationParamsOuter.startId, id: null, name: "Start" }], 0, 0, 0, 0, true, initialParams);

    let sortedRoutes = routes.filter(route => route.stampCount >= calculationParamsOuter.minStampCount)
        .sort((a, b) => {
            if (b.stampCount - a.stampCount === 0) {  // If stampCounts are equal, use secondary sort
                return a.distance - b.distance;
            }
            return b.stampCount - a.stampCount;  // Primary sort by stampCount
        });

    // Only return the top five distinct stamp sets.
    sortedRoutes = filterUniquePaths(sortedRoutes, regularKeys)
        .slice(0, 5);
    sortedRoutes.forEach(r => r.path.shift());
    sortedRoutes = await addPositionStrings(sortedRoutes);
    return sortedRoutes;
}

async function addPositionStrings(aRoutes) {

    let uniqueIds = new Set();

    aRoutes.forEach(route => {
        route.path.forEach(item => {
            if (item?.id) {
                uniqueIds.add(item.id);
            }
        });
    });

    // Convert Set to Array
    uniqueIds = Array.from(uniqueIds);

    if (uniqueIds.length === 0) {
        return [];
    }

    const aTravelTimesWithPositionString = await cds.run(
        SELECT.from('hwb_db_TravelTimes').columns('ID', 'positionString', 'source').where({ ID: { in: uniqueIds } })
    );
    const sources = new Map(aTravelTimesWithPositionString.map(row => [row.ID ?? row.id, row.source]));
    const dataMap = aTravelTimesWithPositionString.reduce((map, obj) => {
        // probably old local db
        map[obj.ID] = compactPositionString(obj.positionString);
        // below from production
        map[obj.id] = compactPositionString(obj.positionstring);
        return map;
    }, {});

    aRoutes.forEach(route => {
        route.id = route.path.reduce((acc, obj) => acc + ";" + obj.id, "").substring(1);
        let itemOrder = 0;
        route.path.forEach(item => {
            item.positionString = dataMap[item.id];
            item.source = sources.get(item.id) ?? null;
            item.order = itemOrder;
            itemOrder++;
        });
    });
    return aRoutes;
}


function filterUniquePaths(paths, regularKeys) {
    // Object to store unique sets of POIs
    const uniquePaths = [];
    const seenPOISets = new Set();

    // Iterate through each path in the data
    paths.forEach(path => {
        // Create a set of POIs from the current path to ensure uniqueness and to ignore order
        const poiSet = new Set(path.path.map(poi => regularKeys.get(poi.poi)).filter(Boolean));

        // Convert the set to a string to use as a unique key (since sets cannot be directly compared)
        const poiSetKey = Array.from(poiSet).sort().join(',');

        // Check if we have already seen this set of POIs
        if (!seenPOISets.has(poiSetKey)) {
            // If not seen, add to the seen sets and to the results
            seenPOISets.add(poiSetKey);
            uniquePaths.push(path);
        }
    });
    return uniquePaths
}

exports.loadSubTree = loadSubTree;
exports.calculateHikingRoutes = calculateHikingRoutes;
exports.addPositionStrings = addPositionStrings;
