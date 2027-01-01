import { showMessage } from '@/lib/confirm-action';
import { useMapScheme } from '@/hooks/use-map-scheme';
import { Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { nativeMapStyleProps } from '@/lib/native-map-style';
import Feather from '@expo/vector-icons/Feather';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import MapView, { Marker, type MapPressEvent, type Region } from 'react-native-maps';

import { ClearableSearchInput } from '@/components/clearable-search-input';
import { AdminGuard } from '@/components/admin-guard';
import { AdminScreen } from '@/components/admin-screen';
import { AdminStampPhotosEditor } from '@/components/admin-stamp-photos-editor';
import { BackButton } from '@/components/page-shell';
import { SkeletonBlock } from '@/components/skeleton';
import {
  createStampbox,
  HttpStatusError,
  searchPlacesByName,
  type PlaceSearchResult,
  type Stampbox,
  type StampPhoto,
  updateStampbox,
} from '@/lib/api';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { isNetworkUnavailableError, requireOnlineForWrite } from '@/lib/offline-write';
import { invalidateStampCatalogQueries, useStampDetailQuery } from '@/lib/queries';
import {
  areStampPhotosEqual,
  createStampPhotoDraft,
  getOwnStampPhotos,
  parseStampPhotoDrafts,
  type StampPhotoDraft,
} from '@/lib/stamp-photos';

type Claims = {
  sub?: string;
};
type DateFieldKey = 'validFrom' | 'validTo';

const REMOTE_SEARCH_MIN_LENGTH = 3;
const REMOTE_SEARCH_DEBOUNCE_MS = 320;
const MAX_VALID_TO_ISO = '2037-12-31T23:00:01.000Z';
const MAX_VALID_TO_DATE_KEY = '2037-12-31';
const FALLBACK_REGION: Region = {
  latitude: 51.7544,
  longitude: 10.6182,
  latitudeDelta: 0.16,
  longitudeDelta: 0.16,
};
const MAP_FOCUS_DELTA = 0.012;
const COORDINATE_PRECISION = 6;

function normalizedText(value: unknown) {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
}

function toNullableNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const parsed = Number(trimmed.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function hasValidCoordinate(latitude: number | null, longitude: number | null) {
  return latitude !== null && longitude !== null;
}

function createRegion(latitude: number, longitude: number, delta = MAP_FOCUS_DELTA): Region {
  return {
    latitude,
    longitude,
    latitudeDelta: delta,
    longitudeDelta: delta,
  };
}

function dateKeyFromUnknown(value: unknown) {
  const raw = normalizedText(value);
  if (!raw) {
    return '';
  }

  const prefix = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (prefix) {
    return `${prefix[1]}-${prefix[2]}-${prefix[3]}`;
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return raw;
  }

  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseApiDateOnly(value?: string) {
  const key = dateKeyFromUnknown(value);
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    return null;
  }

  const [yearRaw, monthRaw, dayRaw] = key.split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  const date = new Date(year, month - 1, day);

  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDateLabel(value: Date | null) {
  if (!value) {
    return 'Nicht gesetzt';
  }

  const day = String(value.getDate()).padStart(2, '0');
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const year = value.getFullYear();
  return `${day}.${month}.${year}`;
}

function toApiDateOnly(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}T00:00:00Z`;
}

function toApiValidTo(value: Date) {
  const dateOnly = toApiDateOnly(value);
  if (dateKeyFromUnknown(dateOnly) === MAX_VALID_TO_DATE_KEY) {
    return MAX_VALID_TO_ISO;
  }

  return dateOnly;
}

function hasMeaningfulStampChange(current: Stampbox, nextPayload: Parameters<typeof updateStampbox>[2]) {
  if ('name' in nextPayload && normalizedText(nextPayload.name) !== normalizedText(current.name)) {
    return true;
  }

  if (
    'description' in nextPayload &&
    normalizedText(nextPayload.description) !== normalizedText(current.description)
  ) {
    return true;
  }

  // Photo fields are only part of the payload when the photos were changed.
  if ('heroImageUrl' in nextPayload) {
    return true;
  }

  if ('validFrom' in nextPayload && dateKeyFromUnknown(nextPayload.validFrom) !== dateKeyFromUnknown(current.validFrom)) {
    return true;
  }

  if ('validTo' in nextPayload && dateKeyFromUnknown(nextPayload.validTo) !== dateKeyFromUnknown(current.validTo)) {
    return true;
  }

  if ('number' in nextPayload && normalizedText(nextPayload.number) !== normalizedText(current.number)) {
    return true;
  }

  if ('orderBy' in nextPayload && normalizedText(nextPayload.orderBy) !== normalizedText(current.orderBy)) {
    return true;
  }

  if ('latitude' in nextPayload) {
    const currentLatitude =
      typeof current.latitude === 'number' && Number.isFinite(current.latitude) ? current.latitude : null;
    if (currentLatitude === null || Math.abs(currentLatitude - nextPayload.latitude!) > 0.0000001) {
      return true;
    }
  }

  if ('longitude' in nextPayload) {
    const currentLongitude =
      typeof current.longitude === 'number' && Number.isFinite(current.longitude) ? current.longitude : null;
    if (currentLongitude === null || Math.abs(currentLongitude - nextPayload.longitude!) > 0.0000001) {
      return true;
    }
  }

  return false;
}

export default function AdminStampEditorScreen() {
  const colors = useTheme();
  const mapScheme = useMapScheme();
  const styles = useStyles();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const stampIdParam = Array.isArray(params.id) ? params.id[0] : params.id;
  const isCreateMode = (stampIdParam || '').toLocaleLowerCase() === 'new';
  const claims = useIdTokenClaims<Claims>();
  const queryClient = useQueryClient();
  const { accessToken, canPerformWrites, isOffline, logout } = useAuth();
  const { refetch: refetchStampDetail } = useStampDetailQuery(!isCreateMode ? stampIdParam : undefined);
  // Saving replaces the whole photo list, so edit the server state and never a cached detail.
  const [loadedStamp, setLoadedStamp] = useState<Stampbox | null>(null);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [photoDrafts, setPhotoDrafts] = useState<StampPhotoDraft[]>([]);
  const initialPhotosRef = useRef<StampPhoto[]>([]);
  const [validFromDate, setValidFromDate] = useState<Date | null>(null);
  const [validToDate, setValidToDate] = useState<Date | null>(null);
  const [activeDateField, setActiveDateField] = useState<DateFieldKey | null>(null);
  const [latitudeText, setLatitudeText] = useState('');
  const [longitudeText, setLongitudeText] = useState('');
  const [numberText, setNumberText] = useState('');
  const [orderByText, setOrderByText] = useState('');
  const [locationSearchQuery, setLocationSearchQuery] = useState('');
  const [locationResults, setLocationResults] = useState<PlaceSearchResult[]>([]);
  const [isLocationSearchLoading, setIsLocationSearchLoading] = useState(false);
  const [locationSearchError, setLocationSearchError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const initializedStampIdRef = useRef<string | null>(null);
  const mapRef = useRef<MapView | null>(null);
  const lastMapCoordinateRef = useRef<{ latitude: number; longitude: number } | null>(null);

  const editedStamp = !isCreateMode && loadedStamp?.ID === stampIdParam ? loadedStamp : null;

  const canLoad = Boolean(accessToken && claims?.sub && stampIdParam) && !isCreateMode;
  const loadStamp = useCallback(async () => {
    setLoadError(null);
    const result = await refetchStampDetail();
    if (result.isSuccess) setLoadedStamp(result.data.stamp);
    else setLoadError(result.error ?? new Error('Der aktuelle Stand konnte nicht geladen werden.'));
  }, [refetchStampDetail]);
  const loadStampRef = useRef(loadStamp);
  loadStampRef.current = loadStamp;
  useEffect(() => {
    if (canLoad) void loadStampRef.current();
  }, [canLoad, stampIdParam]);

  useEffect(() => {
    if (isCreateMode) {
      if (initializedStampIdRef.current === 'new') {
        return;
      }

      initializedStampIdRef.current = 'new';
      setName('');
      setDescription('');
      initialPhotosRef.current = [];
      setPhotoDrafts([]);
      setValidFromDate(null);
      setValidToDate(parseApiDateOnly(MAX_VALID_TO_ISO));
      setActiveDateField(null);
      setLatitudeText('');
      setLongitudeText('');
      setNumberText('');
      setOrderByText('');
      return;
    }

    if (!editedStamp) {
      return;
    }

    if (initializedStampIdRef.current === editedStamp.ID) {
      return;
    }

    initializedStampIdRef.current = editedStamp.ID;
    setName(normalizedText(editedStamp.name));
    setDescription(normalizedText(editedStamp.description));
    initialPhotosRef.current = getOwnStampPhotos(editedStamp);
    setPhotoDrafts(initialPhotosRef.current.map(createStampPhotoDraft));
    setValidFromDate(parseApiDateOnly(editedStamp.validFrom));
    setValidToDate(parseApiDateOnly(editedStamp.validTo));
    setActiveDateField(null);
    setLatitudeText(
      typeof editedStamp.latitude === 'number' && Number.isFinite(editedStamp.latitude)
        ? String(editedStamp.latitude)
        : ''
    );
    setLongitudeText(
      typeof editedStamp.longitude === 'number' && Number.isFinite(editedStamp.longitude)
        ? String(editedStamp.longitude)
        : ''
    );
    setNumberText(normalizedText(editedStamp.number));
    setOrderByText(normalizedText(editedStamp.orderBy));
  }, [editedStamp, isCreateMode]);

  useEffect(() => {
    if (!accessToken) {
      setLocationResults([]);
      setLocationSearchError(null);
      setIsLocationSearchLoading(false);
      return;
    }

    const query = locationSearchQuery.trim();
    if (query.length < REMOTE_SEARCH_MIN_LENGTH) {
      setLocationResults([]);
      setLocationSearchError(null);
      setIsLocationSearchLoading(false);
      return;
    }

    let cancelled = false;
    const timeoutId = setTimeout(() => {
      void (async () => {
        setIsLocationSearchLoading(true);
        setLocationSearchError(null);

        try {
          const latitude = toNullableNumber(latitudeText) ?? undefined;
          const longitude = toNullableNumber(longitudeText) ?? undefined;
          const nextResults = await searchPlacesByName(accessToken, {
            query,
            latitude,
            longitude,
            limit: 8,
          });

          if (cancelled) {
            return;
          }

          setLocationResults(nextResults);
          setLocationSearchError(null);
        } catch (nextError) {
          if (cancelled) {
            return;
          }

          if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
            await logout();
            return;
          }

          setLocationResults([]);
          setLocationSearchError('Orte konnten nicht geladen werden.');
        } finally {
          if (!cancelled) {
            setIsLocationSearchLoading(false);
          }
        }
      })();
    }, REMOTE_SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [accessToken, latitudeText, locationSearchQuery, longitudeText, logout]);

  const parsedLatitude = useMemo(() => toNullableNumber(latitudeText), [latitudeText]);
  const parsedLongitude = useMemo(() => toNullableNumber(longitudeText), [longitudeText]);
  const hasValidMapCoordinate = hasValidCoordinate(parsedLatitude, parsedLongitude);
  const currentMapCoordinate = useMemo(
    () => {
      if (parsedLatitude === null || parsedLongitude === null) {
        return null;
      }

      return {
        latitude: parsedLatitude,
        longitude: parsedLongitude,
      };
    },
    [parsedLatitude, parsedLongitude]
  );

  const mapRegion = useMemo(() => {
    if (currentMapCoordinate) {
      return createRegion(currentMapCoordinate.latitude, currentMapCoordinate.longitude);
    }

    return FALLBACK_REGION;
  }, [currentMapCoordinate]);

  useEffect(() => {
    if (!currentMapCoordinate) {
      lastMapCoordinateRef.current = null;
      return;
    }

    const nextCoordinate = currentMapCoordinate;
    const previousCoordinate = lastMapCoordinateRef.current;

    if (
      previousCoordinate &&
      Math.abs(previousCoordinate.latitude - nextCoordinate.latitude) < 0.0000001 &&
      Math.abs(previousCoordinate.longitude - nextCoordinate.longitude) < 0.0000001
    ) {
      return;
    }

    lastMapCoordinateRef.current = nextCoordinate;
    mapRef.current?.animateToRegion(createRegion(nextCoordinate.latitude, nextCoordinate.longitude), 220);
  }, [currentMapCoordinate]);

  const updateCoordinates = useCallback((latitude: number, longitude: number) => {
    setLatitudeText(latitude.toFixed(COORDINATE_PRECISION));
    setLongitudeText(longitude.toFixed(COORDINATE_PRECISION));
  }, []);

  const handleMapCoordinateChange = useCallback(
    ({ latitude, longitude }: { latitude: number; longitude: number }) => {
      updateCoordinates(latitude, longitude);
    },
    [updateCoordinates]
  );

  const handleMapPress = useCallback(
    (event: MapPressEvent) => {
      handleMapCoordinateChange(event.nativeEvent.coordinate);
    },
    [handleMapCoordinateChange]
  );

  const handleDateChange = useCallback(
    (event: DateTimePickerEvent, selectedDate?: Date) => {
      if (Platform.OS === 'android') {
        setActiveDateField(null);
      }

      if (event.type === 'dismissed' || !selectedDate || !activeDateField) {
        return;
      }

      const nextDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
      if (activeDateField === 'validFrom') {
        setValidFromDate(nextDate);
        return;
      }

      setValidToDate(nextDate);
    },
    [activeDateField]
  );

  const supportsGallery = isCreateMode || editedStamp?.photos !== undefined;

  const validateInputs = useCallback(() => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error('Titel ist erforderlich.');
    }

    const latitude = toNullableNumber(latitudeText);
    const longitude = toNullableNumber(longitudeText);
    if (latitude === null || longitude === null) {
      throw new Error('Latitude und Longitude müssen gültige Zahlen sein.');
    }

    if (latitude < -90 || latitude > 90) {
      throw new Error('Latitude muss zwischen -90 und 90 liegen.');
    }

    if (longitude < -180 || longitude > 180) {
      throw new Error('Longitude muss zwischen -180 und 180 liegen.');
    }

    if (validFromDate && validToDate && validFromDate.getTime() > validToDate.getTime()) {
      throw new Error('validFrom darf nicht nach validTo liegen.');
    }

    const photos = parseStampPhotoDrafts(photoDrafts);
    const [titlePhoto, ...morePhotos] = photos;

    return {
      name: trimmedName,
      description: description.trim() || undefined,
      ...(areStampPhotosEqual(photos, initialPhotosRef.current) ? {} : {
        heroImageUrl: titlePhoto?.url,
        imageCaption: titlePhoto?.caption,
        ...(supportsGallery ? { photos: morePhotos } : {}),
      }),
      validFrom: validFromDate ? toApiDateOnly(validFromDate) : undefined,
      validTo: validToDate ? toApiValidTo(validToDate) : undefined,
      latitude,
      longitude,
      number: numberText.trim() || undefined,
      orderBy: orderByText.trim() || undefined,
    };
  }, [
    description,
    latitudeText,
    longitudeText,
    name,
    numberText,
    orderByText,
    photoDrafts,
    supportsGallery,
    validFromDate,
    validToDate,
  ]);

  const handleSave = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    if (!canPerformWrites || isOffline) {
      showMessage('Offline', 'Admin-Änderungen sind nur online verfügbar.');
      return;
    }

    setIsSaving(true);

    try {
      requireOnlineForWrite(canPerformWrites, 'Admin-Änderungen sind nur online verfügbar.');
      const nextPayload = validateInputs();

      if (isCreateMode) {
        const createdStamp = await createStampbox(accessToken, nextPayload);
        await invalidateStampCatalogQueries(queryClient, claims?.sub, createdStamp?.ID);

        showMessage('Gespeichert', 'Neue Stempelstelle wurde angelegt.', () => {
          if (createdStamp?.ID) {
            router.replace(`/admin/stamps/${createdStamp.ID}` as never);
          } else {
            router.back();
          }
        });
        return;
      }

      if (!editedStamp || !stampIdParam) {
        throw new Error('Stempelstelle konnte nicht geladen werden.');
      }

      const hasLatitudeChange =
        typeof editedStamp.latitude !== 'number' ||
        !Number.isFinite(editedStamp.latitude) ||
        Math.abs(editedStamp.latitude - nextPayload.latitude) > 0.0000001;
      const hasLongitudeChange =
        typeof editedStamp.longitude !== 'number' ||
        !Number.isFinite(editedStamp.longitude) ||
        Math.abs(editedStamp.longitude - nextPayload.longitude) > 0.0000001;

      const updatePayload: Parameters<typeof updateStampbox>[2] = {
        name: nextPayload.name,
        description: nextPayload.description,
        ...('heroImageUrl' in nextPayload ? {
          heroImageUrl: nextPayload.heroImageUrl,
          imageCaption: nextPayload.imageCaption,
          photos: nextPayload.photos,
        } : {}),
        validFrom: nextPayload.validFrom,
        validTo: nextPayload.validTo,
        ...(hasLatitudeChange ? { latitude: nextPayload.latitude } : {}),
        ...(hasLongitudeChange ? { longitude: nextPayload.longitude } : {}),
        number: nextPayload.number,
        orderBy: nextPayload.orderBy,
      };

      if (!hasMeaningfulStampChange(editedStamp, updatePayload)) {
        showMessage('Keine Änderung', 'Es wurden keine Unterschiede erkannt.');
        return;
      }

      await updateStampbox(accessToken, stampIdParam, updatePayload);
      await invalidateStampCatalogQueries(queryClient, claims?.sub, stampIdParam);
      showMessage('Gespeichert', 'Stempelstelle wurde aktualisiert.', () => router.back());
    } catch (nextError) {
      if (isNetworkUnavailableError(nextError)) {
        showMessage('Offline', nextError.message);
        return;
      }

      if (nextError instanceof Error && nextError.name === 'UnauthorizedError') {
        await logout();
        return;
      }

      if (nextError instanceof HttpStatusError) {
        if (nextError.status === 403) {
          showMessage('Keine Berechtigung', 'Nur Admins dürfen Stempelstellen bearbeiten.');
          return;
        }

        if (nextError.status === 405) {
          showMessage(
            'Backend nicht freigeschaltet',
            'Das Backend erlaubt diese Aktion aktuell noch nicht.'
          );
          return;
        }
      }

      showMessage('Fehler beim Speichern', nextError instanceof Error ? nextError.message : 'Unbekannter Fehler');
    } finally {
      setIsSaving(false);
    }
  }, [
    accessToken,
    canPerformWrites,
    claims?.sub,
    editedStamp,
    isCreateMode,
    isOffline,
    logout,
    queryClient,
    router,
    stampIdParam,
    validateInputs,
  ]);

  const locationSearchHint = useMemo(() => {
    if (locationSearchQuery.trim().length < REMOTE_SEARCH_MIN_LENGTH) {
      return `Mindestens ${REMOTE_SEARCH_MIN_LENGTH} Zeichen für Ortssuche eingeben.`;
    }

    if (isLocationSearchLoading) {
      return 'Suche Orte...';
    }

    if (locationSearchError) {
      return locationSearchError;
    }

    if (locationResults.length === 0) {
      return 'Keine Orte gefunden.';
    }

    return null;
  }, [isLocationSearchLoading, locationResults.length, locationSearchError, locationSearchQuery]);

  const isPending = !isCreateMode && !editedStamp && !loadError;

  return (
    <AdminGuard>
      <AdminScreen>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.headerRow}>
            <BackButton onPress={() => router.back()} />
            <View style={styles.headerCopy}>
              <Text style={styles.title}>
                {isCreateMode ? 'Neue Stempelstelle' : 'Stempelstelle bearbeiten'}
              </Text>
              <Text style={styles.subtitle}>
                {isCreateMode
                  ? 'Pflicht: Titel + Latitude/Longitude.'
                  : 'Use Case: Stempelstelle verlegt -> nur Position anpassen und speichern.'}
              </Text>
            </View>
          </View>

          {isPending ? (
            <View style={styles.skeletonWrap}>
              <SkeletonBlock height={52} radius={14} width="100%" />
              <SkeletonBlock height={120} radius={14} width="100%" />
              <SkeletonBlock height={52} radius={14} width="100%" />
              <SkeletonBlock height={52} radius={14} width="100%" />
            </View>
          ) : !isCreateMode && !editedStamp ? (
            <View style={styles.errorCard}>
              <Text style={styles.errorTitle}>Stempelstelle konnte nicht geladen werden</Text>
              <Text style={styles.errorBody}>
                Zum Bearbeiten wird der aktuelle Stand vom Server benötigt. Prüfe deine Verbindung und versuche es erneut.
              </Text>
              <Pressable
                onPress={() => {
                  void loadStamp();
                }}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
                <Text style={styles.secondaryButtonLabel}>Erneut laden</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.fieldCard}>
                <Text style={styles.fieldLabel}>Titel *</Text>
                <TextInput
                  autoCapitalize="sentences"
                  autoCorrect
                  onChangeText={setName}
                  placeholder="Name der Stempelstelle"
                  placeholderTextColor={colors.app.textMuted}
                  style={styles.input}
                  value={name}
                />

                <Text style={styles.fieldLabel}>Beschreibung</Text>
                <TextInput
                  autoCapitalize="sentences"
                  multiline
                  onChangeText={setDescription}
                  placeholder="Kurze Beschreibung"
                  placeholderTextColor={colors.app.textMuted}
                  style={[styles.input, styles.textArea]}
                  textAlignVertical="top"
                  value={description}
                />

                <View style={styles.dateRow}>
                  <View style={styles.dateField}>
                    <Text style={styles.fieldLabel}>validFrom</Text>
                    <Pressable
                      onPress={() => setActiveDateField((current) => (current === 'validFrom' ? null : 'validFrom'))}
                      style={({ pressed }) => [styles.dateButton, pressed && styles.pressed]}>
                      <Feather color={colors.ink('#2e6b4b')} name="calendar" size={14} />
                      <Text style={styles.dateButtonLabel}>{formatDateLabel(validFromDate)}</Text>
                    </Pressable>
                    <Pressable onPress={() => setValidFromDate(null)} style={({ pressed }) => [pressed && styles.pressed]}>
                      <Text style={styles.dateClearLabel}>Leeren</Text>
                    </Pressable>
                  </View>
                  <View style={styles.dateField}>
                    <Text style={styles.fieldLabel}>validTo</Text>
                    <Pressable
                      onPress={() => setActiveDateField((current) => (current === 'validTo' ? null : 'validTo'))}
                      style={({ pressed }) => [styles.dateButton, pressed && styles.pressed]}>
                      <Feather color={colors.ink('#2e6b4b')} name="calendar" size={14} />
                      <Text style={styles.dateButtonLabel}>{formatDateLabel(validToDate)}</Text>
                    </Pressable>
                    <Pressable onPress={() => setValidToDate(null)} style={({ pressed }) => [pressed && styles.pressed]}>
                      <Text style={styles.dateClearLabel}>Leeren</Text>
                    </Pressable>
                  </View>
                </View>

                {activeDateField ? (
                  <DateTimePicker
                    display={Platform.OS === 'ios' ? 'inline' : 'default'}
                    mode="date"
                    onChange={handleDateChange}
                    value={activeDateField === 'validFrom' ? validFromDate ?? new Date() : validToDate ?? new Date()}
                  />
                ) : null}

                <Text style={styles.fieldLabel}>Nummer</Text>
                <TextInput
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={setNumberText}
                  placeholder="z. B. 147"
                  placeholderTextColor={colors.app.textMuted}
                  style={styles.input}
                  value={numberText}
                />

                <Text style={styles.fieldLabel}>Sortierung (`orderBy`)</Text>
                <TextInput
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={setOrderByText}
                  placeholder="z. B. 0147"
                  placeholderTextColor={colors.app.textMuted}
                  style={styles.input}
                  value={orderByText}
                />
              </View>

              <AdminStampPhotosEditor
                accessToken={accessToken}
                disabled={isSaving}
                drafts={photoDrafts}
                onChange={setPhotoDrafts}
                supportsGallery={supportsGallery}
              />

              <View style={styles.fieldCard}>
                <Text style={styles.fieldCardTitle}>Location</Text>
                <Text style={styles.fieldHint}>
                  Für „Stempelstelle verlegt“ reicht es, Latitude und Longitude anzupassen.
                </Text>
                <Text style={styles.fieldHint}>
                  Marker ziehen oder auf die Karte tippen, um die Position direkt zu setzen.
                </Text>

                <View style={styles.mapCard}>
                  <MapView
                    {...nativeMapStyleProps(mapScheme)}
                    initialRegion={mapRegion}
                    onPress={handleMapPress}
                    ref={mapRef}
                    rotateEnabled={false}
                    scrollEnabled
                    style={styles.map}
                    toolbarEnabled={false}>
                    {currentMapCoordinate ? (
                      <Marker
                        coordinate={currentMapCoordinate}
                        draggable
                        onDragEnd={(event) => handleMapCoordinateChange(event.nativeEvent.coordinate)}
                        pinColor="#2e6b4b"
                      />
                    ) : null}
                  </MapView>
                  {!hasValidMapCoordinate ? (
                    <View pointerEvents="none" style={styles.mapOverlay}>
                      <Text style={styles.mapOverlayTitle}>Koordinaten fehlen</Text>
                      <Text style={styles.mapOverlayBody}>
                        Gib Latitude und Longitude ein oder nutze die Ortssuche.
                      </Text>
                    </View>
                  ) : null}
                </View>

                <Text style={styles.fieldLabel}>Ort suchen</Text>
                <ClearableSearchInput standalone
                  autoCapitalize="words"
                  autoCorrect={false}
                  onChangeText={setLocationSearchQuery}
                  placeholder="Ort oder Adresse suchen"
                  placeholderTextColor={colors.app.textMuted}
                  style={styles.input}
                  value={locationSearchQuery}
                />
                {locationSearchHint ? <Text style={styles.locationHint}>{locationSearchHint}</Text> : null}

                {locationResults.length > 0 ? (
                  <View style={styles.locationResultList}>
                    {locationResults.map((result) => (
                      <Pressable
                        key={result.placeId}
                        onPress={() => {
                          updateCoordinates(result.latitude, result.longitude);
                          setLocationSearchQuery(result.name);
                          setLocationResults([]);
                        }}
                        style={({ pressed }) => [styles.locationResultRow, pressed && styles.pressed]}>
                        <Text numberOfLines={1} style={styles.locationResultTitle}>
                          {result.name}
                        </Text>
                        <Text numberOfLines={1} style={styles.locationResultMeta}>
                          {result.formattedAddress}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}

                <View style={styles.coordinateRow}>
                  <View style={styles.coordinateField}>
                    <Text style={styles.fieldLabel}>Latitude *</Text>
                    <TextInput
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="decimal-pad"
                      onChangeText={setLatitudeText}
                      placeholder="51.75440"
                      placeholderTextColor={colors.app.textMuted}
                      style={styles.input}
                      value={latitudeText}
                    />
                  </View>
                  <View style={styles.coordinateField}>
                    <Text style={styles.fieldLabel}>Longitude *</Text>
                    <TextInput
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="decimal-pad"
                      onChangeText={setLongitudeText}
                      placeholder="10.61820"
                      placeholderTextColor={colors.app.textMuted}
                      style={styles.input}
                      value={longitudeText}
                    />
                  </View>
                </View>
              </View>

              <Pressable
                disabled={isSaving}
                onPress={() => {
                  void handleSave();
                }}
                style={({ pressed }) => [
                  styles.primaryButton,
                  isSaving && styles.primaryButtonDisabled,
                  pressed && !isSaving && styles.pressed,
                ]}>
                {isSaving ? (
                  <ActivityIndicator color={colors.ink('#f5f3ee')} size="small" />
                ) : (
                  <>
                    <Feather color={colors.ink('#f5f3ee')} name="save" size={15} />
                    <Text style={styles.primaryButtonLabel}>
                      {isCreateMode ? 'Stempelstelle anlegen' : 'Änderungen speichern'}
                    </Text>
                  </>
                )}
              </Pressable>
            </>
          )}
        </ScrollView>
      </AdminScreen>
    </AdminGuard>
  );
}

const useStyles = themedStyles((colors) => ({
  content: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 220,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  headerCopy: {
    flex: 1,
    gap: 4,
  },
  title: {
    color: colors.ink('#1e2a1e'),
    fontSize: 27,
    lineHeight: 33,
    fontWeight: '700',
    fontFamily: Fonts.serif,
  },
  subtitle: {
    color: colors.app.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  fieldCard: {
    borderRadius: 18,
    backgroundColor: colors.fill('#ffffff'),
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 8,
  },
  fieldCardTitle: {
    color: colors.ink('#1e2a1e'),
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  fieldHint: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
    marginBottom: 2,
  },
  mapCard: {
    marginTop: 4,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.line('#d8d4cc'),
    backgroundColor: colors.fill('#eef2eb'),
  },
  map: {
    height: 260,
    width: '100%',
  },
  mapOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: colors.fill('rgba(245, 243, 238, 0.72)'),
    gap: 6,
  },
  mapOverlayTitle: {
    color: colors.ink('#1e2a1e'),
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  mapOverlayBody: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  dateRow: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  dateField: {
    flex: 1,
    minWidth: 180,
    gap: 6,
  },
  dateButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.buddy.inputBorderStrong,
    backgroundColor: colors.fill('#fbfaf7'),
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateButtonLabel: {
    color: colors.ink('#1e2a1e'),
    fontSize: 14,
    lineHeight: 20,
  },
  dateClearLabel: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  fieldLabel: {
    color: colors.ink('#2f3f2f'),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.buddy.inputBorderStrong,
    backgroundColor: colors.fill('#fbfaf7'),
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.ink('#1e2a1e'),
    fontSize: 14,
    lineHeight: 20,
  },
  textArea: {
    minHeight: 92,
  },
  coordinateRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    flexWrap: 'wrap',
  },
  coordinateField: {
    flex: 1,
    gap: 6,
  },
  locationHint: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  locationResultList: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line('#d8d4cc'),
    overflow: 'hidden',
  },
  locationResultRow: {
    backgroundColor: colors.fill('#fdfcf9'),
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.line('#ece8df'),
  },
  locationResultTitle: {
    color: colors.ink('#1e2a1e'),
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  locationResultMeta: {
    color: colors.app.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  primaryButton: {
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: colors.fill('#2e6b4b'),
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  primaryButtonDisabled: {
    backgroundColor: colors.fill('#6f8c79'),
  },
  primaryButtonLabel: {
    color: colors.ink('#f5f3ee'),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  secondaryButton: {
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: colors.fill('#f0e9dd'),
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  secondaryButtonLabel: {
    color: colors.ink('#2e3a2e'),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  errorCard: {
    borderRadius: 16,
    backgroundColor: colors.fill('#f8ebe8'),
    borderWidth: 1,
    borderColor: colors.line('#e3c8c2'),
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 6,
  },
  errorTitle: {
    color: colors.ink('#6d2f2a'),
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  errorBody: {
    color: colors.ink('#8a4a42'),
    fontSize: 13,
    lineHeight: 18,
  },
  skeletonWrap: {
    gap: 10,
  },
  pressed: {
    opacity: 0.84,
  },
}));
