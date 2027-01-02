import Feather from '@expo/vector-icons/Feather';
import { createLibrary, defineComponent, useIsStreaming, useTriggerAction } from '@openuidev/react-lang';
import { useRouter } from 'expo-router';
import React, { createContext, useContext, useState } from 'react';
import { Linking, Platform, Pressable, Text as NativeText, View } from 'react-native';
import Svg, { Circle, G, Path, Polyline, Text as SvgText } from 'react-native-svg';
import { z } from 'zod';

import { StampImage } from '@/components/stamp-image';
import { PageButton, PageCard } from '@/components/page-shell';
import { useStampLookup } from '@/components/assistant/stamp-lookup';
import { Fonts, Radii } from '@/constants/theme';
import { filterChip, filterChipLabel } from '@/constants/text-styles';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { Stampbox } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { buildAuthenticatedImageSource } from '@/lib/images';

/**
 * The parts an answer can consist of. Names and properties must match the library of the service
 * (service-library.spec.json, copied from the website repository); assistant-library.test.tsx compares them.
 */

/** True while the conversation takes no question, so the choices of earlier answers are locked too. */
export const QuestionsLockedContext = createContext(false);

const defined = <T,>(items: (T | undefined)[]) => [...new Set(items)].filter((item): item is T => item !== undefined);

const Text = defineComponent({
  name: 'Text',
  description: 'Paragraph',
  props: z.object({ text: z.string() }),
  component: function AnswerText({ props }) {
    const styles = useStyles();
    return <NativeText selectable style={styles.text}>{props.text}</NativeText>;
  },
});

const StampCard = defineComponent({
  name: 'StampCard',
  description: 'One regular station',
  props: z.object({ number: z.number(), reason: z.string() }),
  component: function AnswerStampCard({ props }) {
    const styles = useStyles();
    const router = useRouter();
    const { accessToken, isAuthenticated } = useAuth();
    const lookup = useStampLookup();
    const stamp = lookup.regular(props.number);
    // Without the stamp list the number and the reason still help; an unknown number does not.
    if (!stamp && (lookup.ready || !props.number)) return null;
    const image = stamp?.heroImageUrl?.trim() || stamp?.image?.trim();
    const visited = isAuthenticated && !!stamp?.hasVisited;
    const title = stamp ? stamp.name : `Stempelstelle ${props.number}`;
    return (
      <Pressable
        accessibilityLabel={`HWN ${props.number}: ${title}. ${visited ? 'Besucht. ' : ''}${props.reason ?? ''}`}
        accessibilityRole={stamp ? 'link' : undefined}
        disabled={!stamp}
        onPress={() => router.push(`/stamps/${stamp?.ID}` as never)}
        style={({ pressed }) => [styles.stampCard, pressed && styles.pressed]}>
        {image ? <StampImage cachePolicy="disk" contentFit="cover" source={buildAuthenticatedImageSource(image, accessToken, { width: 128 })} style={styles.stampImage} /> : null}
        <View style={styles.stampBody}>
          <View style={styles.stampMeta}>
            <NativeText style={styles.stampNumber}>HWN {props.number}</NativeText>
            {visited ? <NativeText style={styles.visited}>Besucht</NativeText> : null}
          </View>
          <NativeText style={styles.stampName}>{title}</NativeText>
          {props.reason ? <NativeText style={styles.small}>{props.reason}</NativeText> : null}
        </View>
      </Pressable>
    );
  },
});

const StampList = defineComponent({
  name: 'StampList',
  description: 'Recommended stations',
  props: z.object({ stamps: z.array(StampCard.ref) }),
  component: function AnswerStampList({ props, renderNode }) {
    const styles = useStyles();
    return <View style={styles.list}>{renderNode(props.stamps)}</View>;
  },
});

type Located = Stampbox & { latitude: number; longitude: number };
const isLocated = (stamp: Stampbox): stamp is Located => Number.isFinite(stamp.latitude) && Number.isFinite(stamp.longitude);

export function straightLineKm(a: Pick<Located, 'latitude' | 'longitude'>, b: Pick<Located, 'latitude' | 'longitude'>) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
const formatKm = (km: number) => `${km.toFixed(1).replace('.', ',')} km`;

function Sketch({ stamps, title }: { stamps: Located[]; title: string }) {
  const styles = useStyles();
  const { buddy } = useTheme();
  const WIDTH = 320;
  const HEIGHT = 190;
  const PAD = 30;
  const xs = stamps.map((stamp) => stamp.longitude * Math.cos((51.75 * Math.PI) / 180));
  const ys = stamps.map((stamp) => -stamp.latitude);
  const [minX, minY] = [Math.min(...xs), Math.min(...ys)];
  const [spanX, spanY] = [Math.max(...xs) - minX, Math.max(...ys) - minY];
  const scale = Math.min((WIDTH - 2 * PAD) / (spanX || 1e-6), (HEIGHT - 2 * PAD) / (spanY || 1e-6), 10000);
  const points = stamps.map((stamp, index) => ({
    stamp,
    x: (WIDTH - spanX * scale) / 2 + (xs[index] - minX) * scale,
    y: (HEIGHT - spanY * scale) / 2 + (ys[index] - minY) * scale,
  }));
  return (
    <PageCard style={styles.box}>
      <NativeText style={styles.boxTitle}>{title}</NativeText>
      <View accessible={false} aria-hidden style={styles.sketch}>
        <Svg height="100%" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%">
          <Polyline fill="none" points={points.map((point) => `${point.x},${point.y}`).join(' ')} stroke={buddy.inputBorderStrong} strokeDasharray="5 5" strokeWidth={1.5} />
          {points.map(({ stamp, x, y }) => (
            <G key={stamp.ID}>
              <Circle cx={x} cy={y} fill={buddy.primary} r={15} />
              <SvgText fill={buddy.onPrimary} fontFamily={Platform.OS === 'web' ? Fonts.sans : undefined} fontSize={12} fontWeight="700" textAnchor="middle" x={x} y={y + 4}>{String(Number(stamp.number))}</SvgText>
            </G>
          ))}
          <Path d={`M${WIDTH - 16} 30V12m-5 6 5-6 5 6`} fill="none" stroke={buddy.hint} strokeWidth={1.5} />
        </Svg>
      </View>
      <View style={styles.legs}>
        {stamps.slice(1).map((stamp, index) => (
          <NativeText key={stamp.ID} style={styles.small}>
            HWN {Number(stamps[index].number)} bis HWN {Number(stamp.number)}: {formatKm(straightLineKm(stamps[index], stamp))}
          </NativeText>
        ))}
      </View>
      <NativeText style={styles.hint}>Norden ist oben. Entfernungen sind Luftlinie, der Weg zu Fuß ist länger.</NativeText>
    </PageCard>
  );
}

const StampMap = defineComponent({
  name: 'StampMap',
  description: 'Sketch of two to six stations',
  props: z.object({ numbers: z.array(z.number()), title: z.string() }),
  component: function AnswerStampMap({ props }) {
    const streaming = useIsStreaming();
    const lookup = useStampLookup();
    const stamps = defined((props.numbers ?? []).map(lookup.regular)).filter(isLocated).slice(0, 6);
    if (stamps.length < 2 || (streaming && !props.title)) return null;
    return <Sketch stamps={stamps} title={props.title} />;
  },
});

const SpecialStamps = defineComponent({
  name: 'SpecialStamps',
  description: 'Special stamps',
  props: z.object({ keys: z.array(z.string()) }),
  component: function AnswerSpecialStamps({ props }) {
    const styles = useStyles();
    const router = useRouter();
    const { buddy } = useTheme();
    const lookup = useStampLookup();
    const streaming = useIsStreaming();
    const stamps = defined((props.keys ?? []).map(lookup.special)).slice(0, 12);
    const missing = !streaming && stamps.length < Math.min(12, new Set(props.keys ?? []).size);
    return (
      <View style={styles.list}>
        {stamps.map((stamp) => (
          <Pressable key={stamp.ID} accessibilityRole="link" onPress={() => router.push(`/stamps/${stamp.ID}` as never)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.rowBody}>
              <NativeText style={styles.rowTitle}>{stamp.name}</NativeText>
              <NativeText style={styles.hint}>Sonderstempel{stamp.number ? ` ${stamp.number}` : ''}</NativeText>
            </View>
            <Feather color={buddy.icon} name="chevron-right" size={20} />
          </Pressable>
        ))}
        {/* The app only lists special stamps with a confirmed place. */}
        {missing ? <NativeText style={styles.hint}>Zu weiteren Sonderstempeln kennt die App keinen bestätigten Standort.</NativeText> : null}
      </View>
    );
  },
});

const Fact = defineComponent({
  name: 'Fact',
  description: 'One labelled value',
  props: z.object({ label: z.string(), value: z.string() }),
  component: function AnswerFact({ props }) {
    const styles = useStyles();
    return (
      <View accessible style={styles.fact}>
        <NativeText style={styles.factLabel}>{props.label}</NativeText>
        <NativeText style={styles.factValue}>{props.value}</NativeText>
      </View>
    );
  },
});

const Facts = defineComponent({
  name: 'Facts',
  description: 'Key facts about one station or topic',
  props: z.object({ title: z.string(), facts: z.array(Fact.ref) }),
  component: function AnswerFacts({ props, renderNode }) {
    const styles = useStyles();
    return (
      <PageCard style={styles.box}>
        <NativeText style={styles.boxTitle}>{props.title}</NativeText>
        {renderNode(props.facts)}
      </PageCard>
    );
  },
});

const Checklist = defineComponent({
  name: 'Checklist',
  description: 'Items to tick off',
  props: z.object({ title: z.string(), items: z.array(z.string()) }),
  component: function AnswerChecklist({ props }) {
    const styles = useStyles();
    const { buddy } = useTheme();
    const [ticked, setTicked] = useState<number[]>([]);
    return (
      <PageCard style={[styles.box, styles.checklist]}>
        <NativeText style={styles.boxTitle}>{props.title}</NativeText>
        {(props.items ?? []).map((item, index) => {
          const checked = ticked.includes(index);
          return (
            <Pressable key={index} accessibilityRole="checkbox" accessibilityState={{ checked }} aria-checked={checked}
              onPress={() => setTicked(checked ? ticked.filter((other) => other !== index) : [...ticked, index])}
              style={styles.check}>
              <Feather color={checked ? buddy.accent : buddy.inputBorderStrong} name={checked ? 'check-square' : 'square'} size={20} />
              <NativeText style={[styles.checkLabel, checked && styles.checkLabelDone]}>{item}</NativeText>
            </Pressable>
          );
        })}
      </PageCard>
    );
  },
});

const Notice = defineComponent({
  name: 'Notice',
  description: 'Important hint',
  props: z.object({ text: z.string(), tone: z.enum(['info', 'warning']) }),
  component: function AnswerNotice({ props }) {
    return <AssistantNotice warning={props.tone === 'warning'}>{props.text}</AssistantNotice>;
  },
});

export function AssistantNotice({ children, warning = false }: React.PropsWithChildren<{ warning?: boolean }>) {
  const styles = useStyles();
  const { app, buddy } = useTheme();
  return (
    <View style={styles.notice}>
      <Feather color={warning ? app.warning : buddy.icon} name={warning ? 'alert-triangle' : 'info'} size={18} style={styles.noticeIcon} />
      <NativeText style={styles.noticeText}>{warning ? <NativeText style={styles.strong}>Achtung: </NativeText> : null}{children}</NativeText>
    </View>
  );
}

/** Regular badges that only depend on the number of different stamps. */
const BADGES = [
  { name: 'Bronze', stamps: 8 }, { name: 'Silber', stamps: 16 }, { name: 'Gold', stamps: 24 },
  { name: 'Wanderkönig', stamps: 50 }, { name: 'Kaiserrucksack', stamps: 100 },
  { name: 'Kaiserschuh', stamps: 150 }, { name: 'Wanderkaiser', stamps: 222 },
];

const BadgeProgress = defineComponent({
  name: 'BadgeProgress',
  description: 'Progress to the next badge',
  props: z.object({ count: z.number() }),
  component: function AnswerBadgeProgress({ props }) {
    const styles = useStyles();
    const count = Math.max(0, Math.min(222, Math.floor(Number(props.count) || 0)));
    const next = BADGES.find((badge) => badge.stamps > count);
    const reached = BADGES.filter((badge) => badge.stamps <= count).pop();
    const goal = next?.stamps ?? 222;
    return (
      <PageCard style={styles.box}>
        <NativeText style={styles.boxTitle}>{next ? `Noch ${goal - count} Stempel bis ${next.name}` : 'Alle 222 Stempel gesammelt'}</NativeText>
        <View accessibilityLabel={`${count} von ${goal} Stempeln`} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: goal, now: count }} style={styles.track}>
          <View style={[styles.trackFill, { width: `${(count / goal) * 100}%` }]} />
        </View>
        <NativeText style={styles.small}>{count} von {goal} Stempeln{reached ? `. Erreicht: ${reached.name}` : ''}</NativeText>
      </PageCard>
    );
  },
});

const PageLink = defineComponent({
  name: 'PageLink',
  description: 'Button to another page',
  props: z.object({ page: z.enum(['overview', 'special', 'badges', 'beginners', 'planner']) }),
  component: function AnswerPageLink({ props }) {
    const router = useRouter();
    const { isAuthenticated } = useAuth();
    const pages = {
      overview: { label: 'Alle Stempelstellen auf der Karte', icon: 'map', href: '/(tabs)/map' },
      special: { label: 'Sonderstempel auf der Website', icon: 'external-link', href: 'https://www.harzer-wander-buddy.de/sonderstempel' },
      badges: isAuthenticated
        ? { label: 'Deine Abzeichen', icon: 'award', href: '/profile/badges' } as const
        : { label: 'Abzeichen auf der Website', icon: 'external-link', href: 'https://www.harzer-wander-buddy.de/badges' } as const,
      beginners: { label: 'Ratgeber für Anfänger', icon: 'external-link', href: 'https://www.harzer-wander-buddy.de/harzer-wandernadel-anfaenger/' },
      // Guests can plan a round as part of the introduction.
      planner: { label: 'Rundweg planen', icon: 'compass', href: isAuthenticated ? '/tours/automatic' : '/onboarding' },
    } as const;
    const page = pages[props.page];
    if (!page) return null;
    return (
      <PageButton icon={page.icon} label={page.label} variant="secondary"
        onPress={() => { if (page.href.startsWith('https:')) void Linking.openURL(page.href).catch(() => {}); else router.push(page.href as never); }} />
    );
  },
});

const Choices = defineComponent({
  name: 'Choices',
  description: 'Suggested next questions',
  props: z.object({ question: z.string(), options: z.array(z.string()) }),
  component: function AnswerChoices({ props }) {
    const styles = useStyles();
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    const locked = useContext(QuestionsLockedContext);
    return (
      <View style={styles.list}>
        <NativeText style={styles.rowTitle}>{props.question}</NativeText>
        <QuestionChips disabled={streaming || locked} onPress={trigger} questions={(props.options ?? []).slice(0, 4)} />
      </View>
    );
  },
});

export function QuestionChips({ questions, onPress, disabled = false }: { questions: readonly string[]; onPress: (question: string) => void; disabled?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.chips}>
      {questions.map((question, index) => (
        <Pressable key={index} accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={() => onPress(question)}
          style={({ pressed }) => [styles.chip, pressed && styles.pressed, disabled && styles.disabled]}>
          <NativeText style={styles.chipLabel}>{question}</NativeText>
        </Pressable>
      ))}
    </View>
  );
}

const Answer = defineComponent({
  name: 'Answer',
  description: 'Root of every answer',
  props: z.object({
    children: z.array(z.union([Text.ref, StampList.ref, StampMap.ref, SpecialStamps.ref, Facts.ref, Checklist.ref, Notice.ref, BadgeProgress.ref, PageLink.ref, Choices.ref])),
  }),
  component: function AnswerRoot({ props, renderNode }) {
    const styles = useStyles();
    return <View style={styles.answer}>{renderNode(props.children)}</View>;
  },
});

export const assistantLibrary = createLibrary({
  id: 'harzer-wander-assistent-app',
  root: 'Answer',
  components: [Answer, Text, StampList, StampCard, StampMap, SpecialStamps, Facts, Fact, Checklist, Notice, BadgeProgress, PageLink, Choices],
});

const useStyles = themedStyles((colors) => ({
  answer: { gap: 16 },
  text: { color: colors.buddy.cardTitle, fontSize: 16, lineHeight: 24 },
  small: { color: colors.buddy.body, fontSize: 14, lineHeight: 20 },
  hint: { color: colors.buddy.hint, fontSize: 12, lineHeight: 17 },
  strong: { fontWeight: '700' },
  list: { gap: 10 },
  pressed: { opacity: 0.86 },
  disabled: { opacity: 0.48 },
  stampCard: {
    flexDirection: 'row', gap: 14, padding: 12, borderRadius: Radii.card, backgroundColor: colors.buddy.card,
    borderWidth: 1, borderColor: colors.buddy.border,
  },
  stampImage: { width: 76, height: 76, borderRadius: 14, backgroundColor: colors.buddy.illustration },
  stampBody: { flex: 1, minWidth: 0, gap: 3 },
  stampMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  stampNumber: { color: colors.buddy.accent, fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 0.6 },
  visited: {
    color: colors.buddy.titleText, backgroundColor: colors.buddy.selected, borderRadius: Radii.pill, overflow: 'hidden',
    paddingHorizontal: 8, paddingVertical: 1, fontSize: 11, lineHeight: 16, fontWeight: '600',
  },
  stampName: { color: colors.buddy.titleText, fontFamily: Fonts.serif, fontSize: 18, lineHeight: 23 },
  box: { gap: 10 },
  boxTitle: { color: colors.buddy.titleText, fontFamily: Fonts.serif, fontSize: 18, lineHeight: 24 },
  sketch: { aspectRatio: 320 / 190, maxHeight: 260, borderRadius: 14, backgroundColor: colors.buddy.input },
  legs: { gap: 2 },
  row: {
    minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: Radii.card, backgroundColor: colors.buddy.card, borderWidth: 1, borderColor: colors.buddy.border,
  },
  rowBody: { flex: 1, gap: 2 },
  rowTitle: { color: colors.buddy.cardTitle, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  fact: { gap: 2, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.buddy.border },
  factLabel: { color: colors.buddy.hint, fontSize: 12, lineHeight: 17 },
  factValue: { color: colors.buddy.cardTitle, fontSize: 15, lineHeight: 22 },
  checklist: { gap: 2 },
  check: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  checkLabel: { flex: 1, color: colors.buddy.cardTitle, fontSize: 15, lineHeight: 21 },
  checkLabelDone: { color: colors.buddy.hint, textDecorationLine: 'line-through' },
  notice: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: 16, backgroundColor: colors.app.discoverySurface, borderWidth: 1, borderColor: colors.buddy.border },
  noticeIcon: { marginTop: 2 },
  noticeText: { flex: 1, color: colors.buddy.cardTitle, fontSize: 14, lineHeight: 21 },
  track: { height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: colors.buddy.track },
  trackFill: { height: '100%', borderRadius: 5, backgroundColor: colors.buddy.primary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { ...filterChip(colors), maxWidth: '100%', borderRadius: 24 },
  chipLabel: filterChipLabel(colors),
}));
