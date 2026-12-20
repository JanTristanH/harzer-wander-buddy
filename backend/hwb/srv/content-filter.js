// Server-side filter for names that other users see (profile and tour names).
// Profile pictures are held for admin review instead (see community-safety.js).
//
// Two lists keep false positives low: FRAGMENTS match anywhere in the name with
// separators and digit substitutions removed ("F.i.c.k" or "H1tler"); WORDS match only
// whole words because they occur inside harmless words ("Scunthorpe", "Hurenberg").
const FRAGMENTS = [
  // Insults and sexual terms (de)
  'arschloch', 'arschficker', 'fotze', 'fick', 'wichser', 'wixer', 'wixxer', 'hurensohn', 'hurenkind',
  'schlampe', 'nutte', 'missgeburt', 'schwuchtel', 'spasti', 'vollidiot', 'scheisse', 'scheiss',
  'vergewaltig', 'kinderporn', 'kinderfick', 'paedophil', 'pedophil', 'porno', 'muschi', 'schwanzlutscher',
  'titten', 'dildo', 'blowjob', 'analsex', 'leckmich',
  // Slurs and extremism
  'nigger', 'nigga', 'neger', 'kanake', 'kanacke', 'judensau', 'untermensch',
  'hitler', 'siegheil', 'heilhitler', 'holocaust', 'auschwitz', 'endloesung', 'reichsfuehrer',
  'whitepower', 'kukluxklan',
  // Insults and sexual terms (en)
  'fuck', 'motherfucker', 'asshole', 'bitch', 'whore', 'faggot', 'retard', 'pussy', 'pornhub',
  'cumshot', 'childporn',
];
const WORDS = [
  'hure', 'huren', 'nazi', 'nazis', 'kkk', 'spast', 'mongo', 'opfer', 'penis', 'vagina',
  'cunt', 'cock', 'dick', 'shit', 'slut', 'rape', 'porn', 'sex', 'anal', 'nsdap', 'kz',
  'arsch', 'schwanz', 'pimmel', 'hoden', 'wichse', 'bastard', 'idiot', 'depp', 'trottel',
];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '€': 'e' };

function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('de-DE')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/\p{M}+/gu, '');
}

function fragmentForm(text) {
  return normalize(text).replace(/[01345778@$!€]/g, char => LEET[char] ?? char).replace(/[^\p{L}]+/gu, '')
    // Collapse repeated letters ("fiiick"), but keep the double letters of the list.
    .replace(/(\p{L})\1{2,}/gu, '$1$1');
}

const FRAGMENT_FORMS = FRAGMENTS.map(term => fragmentForm(term));
const WORD_SET = new Set(WORDS);

/** True when a name contains a filtered term. */
function containsBlockedTerm(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  const compact = fragmentForm(text);
  const singles = compact.replace(/(\p{L})\1+/gu, '$1');
  if (FRAGMENT_FORMS.some(term => compact.includes(term) || singles.includes(term.replace(/(\p{L})\1+/gu, '$1')))) {
    return true;
  }
  const words = normalize(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.some(word => WORD_SET.has(word) || WORD_SET.has(word.replace(/[01345778@$!€]/g, c => LEET[c] ?? c)));
}

const BLOCKED_NAME_MESSAGE = 'Dieser Name enthält einen nicht zulässigen Begriff. Bitte wähle einen anderen Namen.';

module.exports = { containsBlockedTerm, BLOCKED_NAME_MESSAGE };
