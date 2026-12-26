import React, { useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { PageButton, PageCard } from '@/components/page-shell';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { ModerationDecision, ModerationMailPreview, RestrictedProfile } from '@/lib/api';

const MIN_REASON = 20;
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

/** Mandatory reason, then exactly the mail the affected person reads, then the decision. */
export function ModerationDecisionForm({ confirmLabel, disabled, onCancel, onPreview, onSubmit }: {
  confirmLabel: string;
  disabled: boolean;
  onCancel: () => void;
  onPreview: (reason: string) => Promise<ModerationMailPreview>;
  onSubmit: (reason: string) => Promise<void>;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<ModerationMailPreview>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const locked = disabled || loading;

  async function attempt(action: () => Promise<void>) {
    setLoading(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.form}>
      {preview ? (
        <>
          <Text style={styles.label}>Das liest die betroffene Person</Text>
          <View style={styles.mail}>
            <Text selectable style={styles.subject}>{preview.subject}</Text>
            <Text selectable style={styles.body}>{preview.text}</Text>
          </View>
          <Text style={styles.hint}>
            {preview.deliveryConfigured
              ? 'Die E-Mail geht nach dem Bestätigen an die verifizierte Adresse des Kontos.'
              : 'Der E-Mail-Versand ist nicht konfiguriert. Die Entscheidung wird gespeichert, aber nicht zugestellt.'}
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.label}>Begründung für die betroffene Person</Text>
          <TextInput accessibilityLabel="Begründung für die betroffene Person" editable={!locked} value={reason}
            onChangeText={setReason} multiline maxLength={2000} placeholder="Welcher Inhalt verstößt wogegen?"
            placeholderTextColor={colors.buddy.placeholder} style={styles.input} />
          <Text style={styles.hint}>
            Mindestens {MIN_REASON} Zeichen. Nenne nicht, wer gemeldet hat, und übernimm keinen Text aus der Meldung.
          </Text>
        </>
      )}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {preview ? (
        <>
          <PageButton label="Begründung ändern" variant="secondary" icon="edit-2" disabled={locked}
            onPress={() => { setPreview(undefined); setError(''); }} />
          <PageButton label={loading ? 'Wird gespeichert …' : confirmLabel} variant="danger" disabled={locked}
            onPress={() => void attempt(() => onSubmit(reason.trim()))} />
        </>
      ) : (
        <PageButton label={loading ? 'Wird geladen …' : 'E-Mail prüfen'} variant="secondary" icon="mail"
          disabled={locked || reason.trim().length < MIN_REASON}
          onPress={() => void attempt(async () => setPreview(await onPreview(reason.trim())))} />
      )}
      <PageButton label="Abbrechen" variant="secondary" disabled={locked} onPress={onCancel} />
    </View>
  );
}

/** Accounts that must not publish. Lifting needs a reason and restores no removed content. */
export function RestrictedProfileList({ profiles, disabled, onLift }: {
  profiles: RestrictedProfile[];
  disabled: boolean;
  onLift: (profile: RestrictedProfile, reason: string) => Promise<void>;
}) {
  const styles = useStyles();
  const [selected, setSelected] = useState('');
  if (!profiles.length) return <Text style={styles.body}>Keine Konten gesperrt.</Text>;
  return profiles.map(profile => (
    <PageCard key={profile.ID} style={styles.card}>
      <Text style={styles.subject}>{profile.name || profile.ID}</Text>
      <Text selectable style={styles.hint}>{[profile.email, profile.ID].filter(Boolean).join(' · ')}</Text>
      {selected === profile.ID ? (
        <LiftForm disabled={disabled} onCancel={() => setSelected('')} onSubmit={reason => onLift(profile, reason)} />
      ) : (
        <PageButton label="Sperre aufheben" variant="secondary" icon="unlock" disabled={disabled}
          accessibilityLabel={`Sperre von ${profile.email || profile.ID} aufheben`} onPress={() => setSelected(profile.ID)} />
      )}
    </PageCard>
  ));
}

function LiftForm({ disabled, onCancel, onSubmit }: {
  disabled: boolean;
  onCancel: () => void;
  onSubmit: (reason: string) => Promise<void>;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  return (
    <View style={styles.form}>
      <Text style={styles.label}>Begründung für die Aufhebung</Text>
      <TextInput accessibilityLabel="Begründung für die Aufhebung" editable={!disabled} value={reason}
        onChangeText={setReason} multiline maxLength={2000} placeholder="Warum wird die Sperre aufgehoben?"
        placeholderTextColor={colors.buddy.placeholder} style={styles.input} />
      <Text style={styles.hint}>
        Mindestens {MIN_REASON} Zeichen. Die Begründung wird gespeichert und steht im Datenexport der Person. Entfernte
        Inhalte werden nicht wiederhergestellt. Die Person erhält keine automatische E-Mail.
      </Text>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <PageButton label="Aufhebung bestätigen" variant="secondary" icon="unlock"
        disabled={disabled || reason.trim().length < MIN_REASON}
        onPress={() => { setError(''); void onSubmit(reason.trim()).catch(cause => setError(errorText(cause))); }} />
      <PageButton label="Abbrechen" variant="secondary" disabled={disabled} onPress={onCancel} />
    </View>
  );
}

const MEASURES: Record<string, string> = {
  restriction_lifted: 'Sperre aufgehoben',
  picture_rejected: 'Profilbild abgelehnt',
  no_action: 'Meldung ohne Maßnahme abgeschlossen',
};
// A repeated moderation may find nothing left to remove or an account that is already restricted.
function measureText({ measure, affected, restrictionExisted }: ModerationDecision) {
  if (measure !== 'account_moderated') return MEASURES[measure] ?? measure;
  return `${affected ? 'Inhalte entfernt' : 'Keine Inhalte entfernt'}, ${restrictionExisted ? 'Sperre bestand bereits' : 'Veröffentlichungen gesperrt'}`;
}
const UNCLEAR = 'Die E-Mail kann trotzdem angekommen sein.';
const DELIVERY_ERRORS: Record<string, string> = {
  no_verified_address: 'Zum Konto gibt es keine verifizierte E-Mail-Adresse.',
  lookup_failed: 'Die Kontoadresse konnte nicht abgerufen werden.',
  no_response: `Der Versanddienst hat nicht geantwortet. ${UNCLEAR}`,
  provider_unavailable: `Der Versanddienst war nicht verfügbar. ${UNCLEAR}`,
  rate_limited: 'Das Versandlimit des Versanddienstes ist erreicht.',
  provider_configuration: 'Der Versanddienst hat Schlüssel oder Absender abgelehnt.',
  provider_rejected: 'Der Versanddienst hat die E-Mail abgelehnt.',
  idempotency_conflict: `In den letzten 24 Stunden wurde bereits eine abweichende Fassung übergeben. ${UNCLEAR}`,
  retry_window_expired: `Die automatischen Versuche sind abgelaufen. ${UNCLEAR}`,
};

function deliveryText({ deliveryStatus, deliveryError, sentAt }: ModerationDecision) {
  const reason = deliveryError ? ` ${DELIVERY_ERRORS[deliveryError] ?? 'Unbekannter Fehler.'}` : '';
  switch (deliveryStatus) {
    case 'pending': return `E-Mail ausstehend.${reason}`;
    case 'sent': return `E-Mail gesendet${sentAt ? ` am ${new Date(sentAt).toLocaleString('de-DE')}` : ''}.`;
    case 'failed': return `E-Mail fehlgeschlagen.${reason}`;
    case 'not_configured': return 'E-Mail nicht gesendet: Der Versand ist nicht konfiguriert.';
    case 'not_required': return 'Keine E-Mail vorgesehen.';
    case 'superseded': return `E-Mail nicht mehr gesendet: Die Sperre wurde vorher aufgehoben.${reason}`;
    default: return '';
  }
}

export function ModerationDecisionList({ decisions, disabled, onRetry }: {
  decisions: ModerationDecision[];
  disabled: boolean;
  onRetry: (decision: ModerationDecision) => void;
}) {
  const styles = useStyles();
  if (!decisions.length) return <Text style={styles.body}>Noch keine Entscheidungen gespeichert.</Text>;
  return decisions.map(decision => {
    const retryable = ['failed', 'not_configured'].includes(decision.deliveryStatus);
    return (
      <PageCard key={decision.ID} style={styles.card}>
        <Text style={styles.subject}>{measureText(decision)}</Text>
        <Text style={styles.hint}>{new Date(decision.decidedAt).toLocaleString('de-DE')} · {decision.targetUser}</Text>
        {decision.reason ? <Text selectable style={styles.body}>{decision.reason}</Text> : null}
        <Text style={retryable ? styles.error : styles.hint}>{deliveryText(decision)}</Text>
        {retryable ? (
          <PageButton label="E-Mail erneut senden" variant="secondary" icon="refresh-cw" disabled={disabled}
            onPress={() => onRetry(decision)} />
        ) : null}
      </PageCard>
    );
  });
}

const useStyles = themedStyles((colors) => ({
  form: { gap: 12 },
  card: { gap: 8 },
  label: { fontSize: 13, fontWeight: '600', color: colors.buddy.titleText },
  input: {
    color: colors.buddy.titleText, backgroundColor: colors.buddy.input, borderWidth: 1, borderRadius: 16, padding: 16,
    borderColor: colors.buddy.inputBorderStrong, fontSize: 16, minHeight: 120, textAlignVertical: 'top',
  },
  mail: { backgroundColor: colors.buddy.input, borderRadius: 16, padding: 16, gap: 12 },
  subject: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.buddy.titleText },
  body: { fontSize: 15, lineHeight: 23, color: colors.buddy.body },
  hint: { fontSize: 13, lineHeight: 20, color: colors.buddy.hint },
  error: { fontSize: 14, lineHeight: 20, color: colors.buddy.error },
}));
