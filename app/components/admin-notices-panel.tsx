import { themedStyles } from '@/hooks/use-theme';
import React, { useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchNoticeReports,
  reviewStampNotice,
  syncOfficialNotices,
  type NoticeSyncResult,
  type StampNoticeReport,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useConnectivity } from "@/lib/connectivity";
import { noticeKindLabels } from "@/lib/stamp-notices";

const statusLabels = {
  pending: "In Prüfung",
  approved: "Veröffentlicht",
  rejected: "Abgelehnt",
  resolved: "Erledigt",
  removed: "Entfernt",
};

function moderationActions(report: StampNoticeReport) {
  if (report.source !== "community") return [];
  if (report.status === "pending") return [["approved", "Freigeben"], ["rejected", "Ablehnen"]];
  if (report.status === "approved") return [["resolved", "Als erledigt markieren"]];
  return [];
}

export function AdminNoticesPanel() {
  const styles = useStyles();
  const { accessToken, currentUserProfile } = useAuth();
  const { isOffline } = useConnectivity();
  const client = useQueryClient();
  const [sync, setSync] = useState<NoticeSyncResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmId, setConfirmId] = useState<string>();
  const [archive, setArchive] = useState(false);
  const reports = useQuery({
    gcTime: 0,
    queryKey: ["admin-notices", currentUserProfile?.id],
    queryFn: () => fetchNoticeReports(accessToken!),
    enabled: Boolean(accessToken) && !isOffline,
    staleTime: 0,
    refetchOnMount: true,
  });
  const visible = reports.data?.filter((report) => {
    const active = report.status === "pending" || report.status === "approved";
    return archive ? !active : active;
  });
  async function run(work: () => Promise<void>) {
    if (busy || isOffline || !accessToken) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Aktion fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }
  async function moderate(ID: string, status: string) {
    await reviewStampNotice(accessToken!, ID, status);
    setConfirmId(undefined);
    await client.invalidateQueries();
    setMessage("Meldung aktualisiert.");
  }
  const disabled = busy || isOffline;
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Sperrungen & Defektmeldungen</Text>
      <Text style={styles.body}>
        Offizielle Hinweise werden von der Harzer Wandernadel übernommen.
        Nutzermeldungen werden erst nach deiner Freigabe veröffentlicht.
      </Text>
      <Text style={styles.meta}>
        Import: eindeutige Stempelnummer oder exakter Name. Nicht zuordenbare
        Einträge bleiben zur Prüfung sichtbar; bestehende Warnungen werden dann
        nicht automatisch entfernt.
      </Text>
      {isOffline ? (
        <Text style={styles.error}>Nur online verfügbar.</Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        disabled={disabled}
        style={styles.button}
        onPress={() =>
          void run(async () =>
            setSync(await syncOfficialNotices(accessToken!, true)),
          )
        }
      >
        <Text style={styles.link}>
          {busy ? "Bitte warten …" : "Offizielle Quelle prüfen (Vorschau)"}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="link"
        onPress={() => void Linking.openURL("https://www.harzer-wandernadel.de/defektmeldungen/")}
        style={styles.button}
      >
        <Text style={styles.link}>Offizielle Webseite öffnen ↗</Text>
      </Pressable>
      {sync ? (
        <View style={styles.preview}>
          <Text style={styles.subtitle}>
            {sync.preview ? "Importvorschau" : "Synchronisierung abgeschlossen"}
          </Text>
          <Text style={styles.body}>
            {sync.matched.length} zugeordnet · {sync.unmatched.length} nicht
            zugeordnet
          </Text>
          <Text style={styles.meta}>
            Abgerufen: {new Date(sync.checkedAt).toLocaleString("de-DE")}
          </Text>
          {sync.matched.map((entry, i) => (
            <Text key={i} style={styles.meta}>
              {entry.stampName}: {entry.message}
            </Text>
          ))}
          {sync.unmatched.map((entry, i) => (
            <Text key={i} style={styles.error}>
              Zuordnung prüfen: {entry.message}
            </Text>
          ))}
          {sync.retainedPrevious ? (
            <Text style={styles.error}>
              Bisherige Warnungen wurden wegen offener Zuordnungen beibehalten.
            </Text>
          ) : null}
          {sync.preview ? (
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              style={styles.button}
              onPress={() =>
                void run(async () => {
                  setSync(await syncOfficialNotices(accessToken!, false));
                  await client.invalidateQueries();
                })
              }
            >
              <Text style={styles.link}>Jetzt synchronisieren</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {message ? (
        <Text accessibilityRole="alert" style={styles.body}>
          {message}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {["Aktuell", "Archiv"].map((label, index) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityState={{ selected: archive === Boolean(index) }}
            style={styles.button}
            onPress={() => {
              setArchive(Boolean(index));
              setConfirmId(undefined);
            }}
          >
            <Text style={styles.link}>{archive === Boolean(index) ? "✓ " : ""}{label}</Text>
          </Pressable>
        ))}
      </View>
      {reports.isPending && !isOffline ? (
        <Text style={styles.meta}>Meldungen werden geladen …</Text>
      ) : null}
      {reports.isError ? (
        <Pressable onPress={() => void reports.refetch()}>
          <Text style={styles.error}>
            Meldungen nicht geladen. Erneut versuchen.
          </Text>
        </Pressable>
      ) : null}
      {visible?.map((report) => (
          <View style={styles.preview} key={report.ID}>
            <Text style={styles.subtitle}>
              {report.stamp?.number} · {report.stamp?.name || report.stamp_ID}
            </Text>
            <Text style={styles.meta}>
              {noticeKindLabels[report.kind]} ·{" "}
              {report.source === "official" ? "Offiziell" : "Community"} ·{" "}
              {statusLabels[report.status]} ·{" "}
              {new Date(report.createdAt).toLocaleDateString("de-DE")}
            </Text>
            <Text style={styles.body}>{report.message}</Text>
            {report.source === "official" && report.kind === "defect" && report.status === "approved" ? (
              confirmId === report.ID ? (
                <>
                  <Text style={styles.body}>
                    Aus der App entfernen? Die Meldung bleibt im Archiv und wird bei unverändertem Import nicht erneut veröffentlicht.
                  </Text>
                  <View style={styles.actions}>
                    <Pressable accessibilityRole="button" disabled={disabled} style={styles.button}
                      onPress={() => setConfirmId(undefined)}>
                      <Text style={styles.link}>Abbrechen</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" disabled={disabled} style={styles.button}
                      onPress={() => void run(() => moderate(report.ID, "removed"))}>
                      <Text style={styles.error}>Entfernen bestätigen</Text>
                    </Pressable>
                  </View>
                </>
              ) : (
                <Pressable accessibilityRole="button" disabled={disabled} style={styles.button}
                  onPress={() => setConfirmId(report.ID)}>
                  <Text style={styles.link}>Defektmeldung entfernen</Text>
                </Pressable>
              )
            ) : null}
            <View style={styles.actions}>
              {moderationActions(report).map(([status, label]) => (
                <Pressable
                  key={status}
                  accessibilityRole="button"
                  disabled={disabled}
                  style={styles.button}
                  onPress={() => void run(() => moderate(report.ID, status))}
                >
                  <Text style={styles.link}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      {visible?.length === 0 ? (
        <Text style={styles.meta}>{archive ? "Das Archiv ist leer." : "Keine aktuellen Meldungen."}</Text>
      ) : null}
    </View>
  );
}
const useStyles = themedStyles((colors) => ({
  actions: { flexDirection: "row", gap: 10, flexWrap: "wrap" },
  card: { backgroundColor: colors.fill('#fff'), borderRadius: 18, padding: 18, gap: 14 },
  title: { color: colors.ink('#1e2a1e'), fontSize: 19, fontWeight: "700" },
  subtitle: { color: colors.ink('#1e2a1e'), fontSize: 15, fontWeight: "600" },
  body: { color: colors.ink('#3e483c'), fontSize: 14, lineHeight: 20 },
  meta: { color: colors.ink('#64705f'), fontSize: 12, lineHeight: 18 },
  error: { color: colors.ink('#a13e2e'), fontSize: 13 },
  link: { color: colors.ink('#2e6b4b'), fontWeight: "600" },
  button: {
    alignSelf: "flex-start",
    borderRadius: 10,
    backgroundColor: colors.fill('#e8eee3'),
    padding: 12,
  },
  preview: {
    borderWidth: 1,
    borderColor: colors.line('#dfd6b8'),
    backgroundColor: colors.fill('#fffcf3'),
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
}));
