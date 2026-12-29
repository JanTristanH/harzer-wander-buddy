import { themedStyles, useTheme } from '@/hooks/use-theme';
import React, { useEffect, useState } from "react";
import {
  Linking,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  fetchStampNoticeReportCooldown,
  reportStampNotice,
  type StampNotice,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useConnectivity } from "@/lib/connectivity";
import { noticeKindLabels, parseActiveNotices } from "@/lib/stamp-notices";

export function StampNoticesSection({
  stampId,
  value,
}: {
  stampId: string;
  value?: string;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const notices = parseActiveNotices(value);
  const { accessToken } = useAuth();
  const { isOffline } = useConnectivity();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<StampNotice["kind"]>("defect");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState<{
    token: string;
    stampId: string;
    until: number;
  } | null>(null);
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  const identity = `${accessToken}:${stampId}`;
  const cooldownUntil =
    cooldown?.token === accessToken && cooldown.stampId === stampId
      ? cooldown.until
      : 0;
  // Guests get no report button; the detail page has one sign-in hint for everything.
  const reportHidden =
    !accessToken || checkedFor !== identity || cooldownUntil > Date.now();
  useEffect(() => {
    let cancelled = false;
    setOpen(false);
    setStatus("");
    if (accessToken && !isOffline) {
      fetchStampNoticeReportCooldown(accessToken, stampId)
        .then((until) => {
          if (!cancelled) {
            setCooldown({ token: accessToken, stampId, until: until ? Date.parse(until) : 0 });
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setCheckedFor(identity);
        });
    } else {
      setCheckedFor(identity);
    }
    return () => { cancelled = true; };
  }, [accessToken, stampId, isOffline, identity]);
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const timer = setTimeout(() => setCooldown(null), cooldownUntil - Date.now());
    return () => clearTimeout(timer);
  }, [cooldownUntil]);
  async function submit() {
    if (!accessToken || isOffline || busy || reportHidden) return;
    setBusy(true);
    setStatus("");
    try {
      await reportStampNotice(accessToken, stampId, kind, message.trim());
      setCooldown({
        token: accessToken,
        stampId,
        until: Date.now() + 24 * 60 * 60 * 1000,
      });
      setMessage("");
      setOpen(false);
      setStatus(
        "Danke! Deine Meldung wird geprüft und erst nach Freigabe veröffentlicht.",
      );
    } catch {
      const until = await fetchStampNoticeReportCooldown(accessToken, stampId).catch(() => null);
      if (until) {
        setCooldown({ token: accessToken, stampId, until: Date.parse(until) });
        setOpen(false);
      }
      setStatus(
        until
          ? "Du kannst diese Stempelstelle nach 24 Stunden wieder melden."
          : "Die Meldung konnte nicht gesendet werden. Bitte erneut versuchen.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Sperrungen & Defekte</Text>
      {notices.length ? (
        notices.map((notice) => (
          <View key={notice.ID} style={styles.warning}>
            <Text style={styles.warningTitle}>
              ⚡ {noticeKindLabels[notice.kind]}
            </Text>
            <Text style={styles.body}>{notice.message}</Text>
            <Text style={styles.meta}>
              {notice.source === "official"
                ? "Harzer Wandernadel"
                : "Community · vom Admin freigegeben"}
              {notice.checkedAt || notice.reviewedAt
                ? ` · Stand ${new Date(notice.checkedAt || notice.reviewedAt!).toLocaleDateString("de-DE")}`
                : ""}
            </Text>
            {notice.source === "official" ? (
              <Pressable
                accessibilityRole="link"
                onPress={() =>
                  void Linking.openURL(
                    "https://www.harzer-wandernadel.de/defektmeldungen/",
                  )
                }
              >
                <Text style={styles.link}>Offizielle Quelle öffnen ↗</Text>
              </Pressable>
            ) : null}
          </View>
        ))
      ) : (
        <Text style={styles.meta}>
          Keine freigegebenen Meldungen bekannt. Das ist keine Garantie für
          freie Wege oder einen intakten Stempel.
        </Text>
      )}
      {isOffline ? (
        <Text style={styles.meta}>
          Offline: zuletzt geladener Stand. Meldungen können erst online
          gesendet werden.
        </Text>
      ) : null}
      {status ? (
        <Text accessibilityRole="alert" style={styles.body}>
          {status}
        </Text>
      ) : null}
      {reportHidden ? null : !open ? (
        <Pressable
          accessibilityRole="button"
          disabled={isOffline}
          onPress={() => setOpen(true)}
          style={styles.button}
        >
          <Text style={styles.link}>Sperrung oder Defekt melden</Text>
        </Pressable>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={styles.meta}>
            Beschreibe deine Beobachtung vor Ort. Die Meldung ist bis zur
            Admin-Freigabe nicht öffentlich. Sie wird nicht an die Harzer
            Wandernadel weitergeleitet.
          </Text>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {(["defect", "closure", "info"] as const).map((item) => (
              <Pressable
                key={item}
                accessibilityRole="radio"
                accessibilityState={{ checked: kind === item }}
                onPress={() => setKind(item)}
                style={[styles.button, kind === item && styles.selected]}
              >
                <Text style={{ color: colors.ink('#000000') }}>{noticeKindLabels[item]}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            accessibilityLabel="Beschreibung der Meldung"
            multiline
            maxLength={2000}
            placeholder="Was ist passiert? Seit wann? Welcher Zugang ist betroffen?"
            placeholderTextColor={colors.ink('#667260')}
            value={message}
            onChangeText={setMessage}
            style={[styles.input, !message && styles.placeholder]}
          />
          <Text style={styles.meta}>
            {message.trim().length}/2000 Zeichen · mindestens 10
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy || isOffline || message.trim().length < 10}
            onPress={() => void submit()}
            style={[
              styles.button,
              (busy || message.trim().length < 10) && { opacity: 0.5 },
            ]}
          >
            <Text style={styles.link}>
              {busy ? "Wird gesendet …" : "Zur Prüfung senden"}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setOpen(false)}>
            <Text style={styles.meta}>Abbrechen</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
const useStyles = themedStyles((colors) => ({
  section: { gap: 12, paddingVertical: 18 },
  heading: { color: colors.ink('#1e2a1e'), fontSize: 19, fontWeight: "700" },
  warning: {
    backgroundColor: colors.fill('#fff4d7'),
    borderColor: colors.line('#e5bb62'),
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 7,
  },
  warningTitle: { color: colors.ink('#75400d'), fontWeight: "700", fontSize: 16 },
  body: { color: colors.ink('#3e483c'), fontSize: 14, lineHeight: 21 },
  meta: { color: colors.app.textMuted, fontSize: 12, lineHeight: 18 },
  link: { color: colors.ink('#2e6b4b'), fontWeight: "600", fontSize: 14 },
  button: {
    alignSelf: "flex-start",
    borderRadius: 10,
    backgroundColor: colors.fill('#e8eee3'),
    padding: 12,
  },
  selected: {
    backgroundColor: colors.fill('#c6dbb8'),
    borderWidth: 1,
    borderColor: colors.line('#2e6b4b'),
  },
  placeholder: { fontStyle: "italic" },
  input: {
    minHeight: 100,
    borderWidth: 1,
    borderColor: colors.buddy.inputBorderStrong,
    padding: 12,
    borderRadius: 10,
    color: colors.ink('#1e2a1e'),
    backgroundColor: colors.fill('#fff'),
  },
}));
