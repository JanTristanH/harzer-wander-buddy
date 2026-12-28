// Server-side filter for names that other users see (profile and tour names).
// Profile pictures are held for admin review instead (see profile-pictures.js).
//
// FRAGMENTS are long, unambiguous terms. They match inside a word, also with digit
// substitutions or stretched letters ("H1tler", "fuuuck"). Spread over several words or
// separators ("F.u.c.k", "Sieg Heil") they only match from a word start to a word end, so
// "Ralf Uckermann" or "Fisch-Lampe" stay allowed.
// WORDS are short or ambiguous terms that also occur inside harmless names
// ("Wernigerode", "Teichmann", "Scunthorpe"); they only match as whole words, also with
// digit substitutions. Letters are never reduced below their spelling in a term, so a
// term cannot shrink into a fragment of a place name.
// Digits and signs are read both as letters ("H1tler") and as separators ("Arsch!", "Nazi88").
const FRAGMENTS = [
  // Insults and sexual terms (de)
  'arschloch', 'arschficker', 'fotze', 'wichser', 'wixxer', 'hurensohn', 'hurenkind',
  'schlampe', 'missgeburt', 'schwuchtel', 'vollidiot', 'scheisse',
  'vergewaltig', 'kinderporn', 'kinderfick', 'paedophil', 'pedophil', 'porno', 'schwanzlutscher',
  'blowjob', 'analsex', 'leckmich', 'fickdich', 'ficken', 'gefickt',
  // Slurs and extremism
  'nigger', 'nigga', 'judensau', 'untermensch', 'kanake', 'kanacke',
  'hitler', 'siegheil', 'heilhitler', 'holocaust', 'auschwitz', 'endloesung', 'reichsfuehrer',
  'whitepower', 'kukluxklan',
  // Insults and sexual terms (en)
  'fuck', 'fucker', 'fucking', 'motherfucker', 'asshole', 'bitch', 'whore', 'faggot', 'pussy', 'pornhub', 'cumshot', 'childporn',
];
const WORDS = [
  'fick', 'fickt', 'wixer', 'neger', 'nutte', 'nutten', 'titten', 'muschi', 'dildo', 'spasti', 'scheiss',
  'hure', 'huren', 'nazi', 'nazis', 'kkk', 'spast', 'mongo', 'opfer', 'penis', 'vagina', 'retard',
  'cunt', 'cock', 'shit', 'slut', 'rape', 'porn', 'sex', 'anal', 'nsdap', 'kz',
  'arsch', 'schwanz', 'pimmel', 'hoden', 'wichse', 'bastard', 'idiot', 'trottel',
];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '€': 'e' };
const LEET_PATTERN = /[0134578@$!€]/g;

function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('de-DE')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/\p{M}+/gu, '');
}
const unleet = text => text.replace(LEET_PATTERN, char => LEET[char] ?? char);

// Stretched letters ("fuuuck") collapse to two, which never shortens a listed term.
const squeeze = text => text.replace(/(\p{L})\1{2,}/gu, '$1$1');
const singles = text => text.replace(/(\p{L})\1+/gu, '$1');
const variants = word => [...new Set([word, squeeze(word), singles(word)])];
// Every letter may be stretched; a double letter in a term needs at least two in the name
// ("nigger" is not "niger" in "Wernigerode").
const letters = term => [...normalize(term).matchAll(/(\p{L})\1*/gu)]
  .map(([run, letter]) => ({ letter, count: run.length }));
const inWord = term => letters(term).map(({ letter, count }) => `${letter}{${count},}`).join('');
const spreadOut = term => letters(term)
  .map(({ letter, count }) => `${letter}(?:[^\\p{L}]*${letter}){${count - 1},}`).join('[^\\p{L}]*');
const FRAGMENT_PATTERN = new RegExp(FRAGMENTS.map(inWord).join('|'), 'u');
const SPREAD_PATTERN = new RegExp(`(?<!\\p{L})(?:${FRAGMENTS.map(spreadOut).join('|')})(?!\\p{L})`, 'u');
const WORD_SET = new Set(WORDS.map(normalize));

function matchesTerm(text) {
  if (FRAGMENT_PATTERN.test(text) || SPREAD_PATTERN.test(text)) return true;
  const words = text.split(/[^\p{L}]+/u).filter(Boolean);
  // Also join single letters that were spelled out ("f i c k").
  const spelled = words.every(word => word.length === 1) ? [words.join('')] : [];
  return [...words, ...spelled].some(word => variants(word).some(form => WORD_SET.has(form)));
}

/** True when a name contains a filtered term. */
function containsBlockedTerm(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  const normalized = normalize(text);
  return matchesTerm(unleet(normalized)) || matchesTerm(normalized);
}

const BLOCKED_NAME_MESSAGE = 'Dieser Name enthält einen nicht zulässigen Begriff. Bitte wähle einen anderen Namen.';
const CONTENT_RESTRICTED_MESSAGE = 'Veröffentlichungen wurden nach einer Moderationsprüfung eingeschränkt. Bitte kontaktiere den Support.';

module.exports = { containsBlockedTerm, BLOCKED_NAME_MESSAGE, CONTENT_RESTRICTED_MESSAGE };
