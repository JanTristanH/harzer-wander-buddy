import Feather from '@expo/vector-icons/Feather';
import { BuiltinActionType, Renderer } from '@openuidev/react-lang';
import { Redirect, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';

import { AssistantNotice, assistantLibrary, QuestionChips, QuestionsLockedContext } from '@/components/assistant/library';
import { StampLookupProvider, useStampLookup } from '@/components/assistant/stamp-lookup';
import { ExternalLink } from '@/components/external-link';
import { useKeyboardHeight } from '@/components/keyboard-viewport';
import { PageShell } from '@/components/page-shell';
import { useSafeAreaInsets } from '@/components/safe-area';
import { MotionButton } from '@/components/ui/motion';
import { Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { askAssistant, buildAssistantMessages, MAX_QUESTION_LENGTH, type AssistantTurn } from '@/lib/assistant-client';
import { appConfig } from '@/lib/config';
import { useSteadyConnectivity } from '@/lib/connectivity';

const PRIVACY_URL = 'https://www.harzer-wander-buddy.de/privacy-policy#wander-assistent';

function suggestions(stamp?: number) {
  return stamp
    ? [`Wie komme ich zu HWN ${stamp} und wo parke ich?`, `Welche Stempel liegen in der Nähe von HWN ${stamp}?`, `Eignet sich HWN ${stamp} für Kinder?`]
    : ['Kurzer Ausflug mit Kindern und einem Wasserfall', 'Ich habe 12 Stempel. Was fehlt mir zum nächsten Abzeichen?', 'Welche Stempel liegen nah beieinander bei Schierke?', 'Was packe ich für eine Herbstwanderung ein?'];
}

function parseStamp(value: string | string[] | undefined) {
  const number = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(number) && number >= 1 && number <= 222 ? number : undefined;
}

export default function AssistantScreen() {
  if (!appConfig.assistantUrl) return <Redirect href="/" />;
  return <StampLookupProvider><Assistant url={appConfig.assistantUrl} /></StampLookupProvider>;
}

function Answer({ turn, disabled, onAsk }: { turn: AssistantTurn; disabled: boolean; onAsk: (question: string) => void }) {
  const styles = useStyles();
  const [empty, setEmpty] = useState(false);
  const busy = turn.state === 'busy';
  return (
    <View style={styles.answer}>
      {turn.answer && !(empty && !busy) ? (
        <Renderer
          isStreaming={busy}
          library={assistantLibrary}
          onAction={(event) => { if (event.type === BuiltinActionType.ContinueConversation) onAsk(event.humanFriendlyMessage); }}
          onParseResult={(result) => setEmpty(!result?.root)}
          response={turn.answer}
        />
      ) : null}
      {/* A model can answer in prose instead of components. Show that as plain text. */}
      {turn.answer && empty && !busy ? <Text selectable style={styles.plain}>{turn.answer}</Text> : null}
      {busy && (!turn.answer || empty) ? <Text style={styles.status}>{turn.status}</Text> : null}
      {turn.state === 'stopped' ? <AssistantNotice>Du hast die Antwort angehalten.</AssistantNotice> : null}
      {turn.error ? (
        <>
          <AssistantNotice warning>{turn.error}</AssistantNotice>
          <QuestionChips disabled={disabled} onPress={() => onAsk(turn.question)} questions={['Noch einmal versuchen']} />
        </>
      ) : null}
    </View>
  );
}

function Assistant({ url }: { url: string }) {
  const styles = useStyles();
  const { buddy } = useTheme();
  const stampNumber = parseStamp(useLocalSearchParams<{ stamp?: string }>().stamp);
  const stampName = useStampLookup().regular(stampNumber)?.name;
  const { confirmedOffline: isOffline } = useSteadyConnectivity();
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [viewport, setViewport] = useState(0);
  const [focused, setFocused] = useState(false);
  // The page already ends above the home indicator, which the keyboard height includes.
  const keyboardPadding = Math.max(0, useKeyboardHeight() - useSafeAreaInsets().bottom);
  const request = useRef<AbortController | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const scrolledTo = useRef(0);
  const nextId = useRef(1);
  const last = turns[turns.length - 1];
  const busy = last?.state === 'busy';

  useEffect(() => () => request.current?.abort(), []);

  const canSend = !!draft.trim() && !isOffline;

  const announce = (text: string) => {
    setAnnouncement(text);
    // Android and web read the live region below.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
  };

  async function send(question: string) {
    const text = question.trim().slice(0, MAX_QUESTION_LENGTH);
    if (!text || request.current || isOffline) return;
    const controller = new AbortController();
    request.current = controller;
    const id = nextId.current++;
    const change = (update: (turn: AssistantTurn) => Partial<AssistantTurn>) =>
      setTurns((all) => all.map((turn) => (turn.id === id ? { ...turn, ...update(turn) } : turn)));
    const messages = buildAssistantMessages(turns, text);
    announce('Der Assistent antwortet.');
    setTurns((all) => [...all.filter((turn) => turn.state !== 'failed'), { id, question: text, answer: '', status: 'Ich denke nach …', state: 'busy' }]);
    try {
      for await (const event of askAssistant(url, messages, controller.signal, stampNumber)) {
        if (event.type === 'text') change((turn) => ({ answer: turn.answer + event.text }));
        else if (event.type === 'reset') change(() => ({ answer: '' }));
        else if (event.type === 'status') change(() => ({ status: event.text }));
        else if (event.type === 'error') {
          change(() => ({ state: 'failed', answer: '', error: event.text }));
          announce(event.text);
        } else {
          change(() => ({ state: 'done' }));
          announce('Die Antwort ist da.');
        }
      }
    } catch {
      // A restarted conversation no longer has this turn.
      if (request.current === controller) {
        change(() => ({ state: 'stopped' }));
        announce('Antwort angehalten.');
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  const submit = () => {
    if (request.current || !canSend) return;
    setDraft('');
    // Leaves the room to the answer; on web the next question can follow right away.
    if (Platform.OS !== 'web') Keyboard.dismiss();
    void send(draft);
  };

  const restart = () => {
    const running = request.current;
    request.current = null;
    running?.abort();
    setTurns([]);
    announce('Neue Unterhaltung.');
  };

  return (
    <PageShell eyebrow="KI-Assistent" fallbackHref="/(tabs)/tours" scroll={false} title="Wander-Assistent">
      <QuestionsLockedContext.Provider value={busy || isOffline}>
      <View style={[styles.fill, { paddingBottom: keyboardPadding }]}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          onLayout={({ nativeEvent }) => setViewport(nativeEvent.layout.height)}
          ref={scroll}
          style={styles.fill}>
          {turns.length === 0 ? (
            <View style={styles.start}>
              <Text style={styles.intro}>Ich bin ein KI-Assistent. Ich suche in den Wegbeschreibungen unserer Website und stelle dir passende Stempelstellen zusammen.</Text>
              <Text style={styles.privacy}>
                Deine Fragen, die letzten Antworten und die geöffnete Stempelstelle gehen an unseren Server und von dort an einen KI-Dienst. Dein Konto und deine Besuche bleiben in der App. Schreib keine persönlichen Daten hinein.{' '}
                <ExternalLink href={PRIVACY_URL} style={styles.link}>Mehr zum Datenschutz</ExternalLink>
              </Text>
              <Text accessibilityRole="header" style={styles.startTitle}>
                {stampNumber ? `Was möchtest du über HWN ${stampNumber}${stampName ? ` ${stampName}` : ''} wissen?` : 'Was hast du vor?'}
              </Text>
              <QuestionChips disabled={isOffline} onPress={(question) => void send(question)} questions={suggestions(stampNumber)} />
            </View>
          ) : null}
          {turns.map((turn) => (
            <View
              key={turn.id}
              onLayout={({ nativeEvent }) => {
                // Show a new question at the top once; afterwards the reader decides.
                if (turn.id !== last.id || scrolledTo.current === turn.id) return;
                scrolledTo.current = turn.id;
                scroll.current?.scrollTo({ y: nativeEvent.layout.y, animated: false });
              }}
              // Room below the newest question, so it can move to the top before its answer has arrived.
              style={[styles.turn, turn.id === last.id && { minHeight: Math.max(0, viewport - CONTENT_BOTTOM) }]}>
              <View style={styles.question}><Text selectable style={styles.questionText}>{turn.question}</Text></View>
              <Answer disabled={busy || isOffline} onAsk={(question) => void send(question)} turn={turn} />
            </View>
          ))}
        </ScrollView>
        <View style={styles.composer}>
          {isOffline ? <Text accessibilityRole="alert" style={styles.offline}>Der Assistent antwortet nur mit Internetverbindung.</Text> : null}
          <View style={[styles.field, focused && styles.fieldFocused]}>
            <TextInput
              accessibilityLabel="Deine Frage"
              maxLength={MAX_QUESTION_LENGTH}
              multiline
              onBlur={() => setFocused(false)}
              onChangeText={setDraft}
              onFocus={() => setFocused(true)}
              onKeyPress={(event) => {
                const key = event.nativeEvent as typeof event.nativeEvent & { shiftKey?: boolean; isComposing?: boolean };
                if (Platform.OS !== 'web' || key.key !== 'Enter' || key.shiftKey || key.isComposing) return;
                event.preventDefault();
                submit();
              }}
              placeholder="Deine Frage"
              placeholderTextColor={buddy.placeholder}
              rows={Platform.OS === 'web' ? 1 : undefined}
              style={styles.input}
              value={draft}
            />
            {busy ? (
              <MotionButton accessibilityLabel="Antwort anhalten" accessibilityRole="button" onPress={() => request.current?.abort()} style={[styles.send, styles.stop]}>
                <Feather color={buddy.onSecondary} name="square" size={18} />
              </MotionButton>
            ) : (
              <MotionButton accessibilityLabel="Frage senden" accessibilityRole="button" accessibilityState={{ disabled: !canSend }} disabled={!canSend}
                onPress={submit} style={[styles.send, !canSend && styles.sendDisabled]}>
                <Feather color={buddy.onPrimary} name="arrow-up" size={22} />
              </MotionButton>
            )}
          </View>
          <View style={styles.foot}>
            <Text style={styles.footText}>Antworten stammen von einer KI und können falsch sein.</Text>
            {turns.length > 0 ? (
              <Pressable accessibilityRole="button" hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }} onPress={restart}>
                <Text style={[styles.footText, styles.link]}>Neue Unterhaltung</Text>
              </Pressable>
            ) : null}
          </View>
          <Text accessibilityLiveRegion="polite" style={styles.announcement}>{announcement}</Text>
        </View>
      </View>
      </QuestionsLockedContext.Provider>
    </PageShell>
  );
}

const CONTENT_BOTTOM = 20;

const useStyles = themedStyles(({ buddy }) => ({
  fill: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 28, paddingBottom: CONTENT_BOTTOM },
  start: { gap: 14, paddingTop: 4 },
  intro: { color: buddy.cardTitle, fontSize: 16, lineHeight: 24 },
  privacy: { color: buddy.hint, fontSize: 13, lineHeight: 19 },
  link: { color: buddy.link, textDecorationLine: 'underline' },
  startTitle: { color: buddy.titleText, fontFamily: Fonts.serif, fontSize: 21, lineHeight: 27, marginTop: 10 },
  turn: { gap: 16, paddingTop: 12 },
  question: { alignSelf: 'flex-end', maxWidth: '88%', borderRadius: 20, borderBottomRightRadius: 6, backgroundColor: buddy.selected, paddingHorizontal: 16, paddingVertical: 11 },
  questionText: { color: buddy.titleText, fontSize: 16, lineHeight: 23 },
  answer: { gap: 12 },
  plain: { color: buddy.cardTitle, fontSize: 16, lineHeight: 24 },
  status: { color: buddy.hint, fontSize: 15, lineHeight: 22 },
  composer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 10, gap: 8 },
  offline: { color: buddy.error, fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
  field: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 5, borderRadius: 29,
    backgroundColor: buddy.input, borderWidth: 1, borderColor: buddy.inputBorderStrong,
  },
  fieldFocused: { borderColor: buddy.accent, boxShadow: `0 0 0 2px ${buddy.accent}` },
  // The field around it shows the focus.
  input: { outlineWidth: 0, flex: 1, minHeight: 48, maxHeight: 130, paddingHorizontal: 14, paddingTop: 13, paddingBottom: 13, color: buddy.titleText, fontSize: 16, lineHeight: 22 },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: buddy.primary },
  sendDisabled: { opacity: 0.48 },
  stop: { backgroundColor: buddy.secondary },
  foot: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16, rowGap: 6, paddingHorizontal: 4 },
  footText: { color: buddy.hint, fontSize: 12, lineHeight: 17 },
  announcement: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0.01 },
}));
