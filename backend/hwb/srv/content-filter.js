// Server-side filter for names that other users see (profile and tour names).
// Profile pictures are held for admin review instead (see profile-pictures.js).
//
// FRAGMENTS are long, unambiguous terms. They match inside a name even with separators,
// digit substitutions or stretched letters removed ("F.i.c.k", "H1tler", "fuuuck").
// WORDS are short or ambiguous terms that also occur inside harmless names
// ("Wernigerode", "Teichmann", "Scunthorpe"); they only match as whole words, also with
// digit substitutions. Letters are never reduced below their spelling in a term, so a
// term cannot shrink into a fragment of a place name.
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
  'fuck', 'motherfucker', 'asshole', 'bitch', 'whore', 'faggot', 'pussy', 'pornhub', 'cumshot', 'childporn',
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
    .normalize('NFD').replace(/\p{M}+/gu, '')
    .replace(LEET_PATTERN, char => LEET[char] ?? char);
}

// Stretched letters ("fuuuck") collapse to two, which never shortens a listed term.
const squeeze = text => text.replace(/(\p{L})\1{2,}/gu, '$1$1');
const singles = text => text.replace(/(\p{L})\1+/gu, '$1');
const variants = word => [...new Set([word, squeeze(word), singles(word)])];
const FRAGMENT_FORMS = FRAGMENTS.map(term => normalize(term));
// Terms without double letters may also match a name whose doubles are collapsed
// ("fuuuck"); terms with double letters never do ("nigger" is not "niger" in "Wernigerode").
const SINGLE_FORMS = FRAGMENT_FORMS.filter(term => singles(term) === term);
const WORD_SET = new Set(WORDS.map(normalize));

/** True when a name contains a filtered term. */
function containsBlockedTerm(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  const normalized = normalize(text);
  const compact = squeeze(normalized.replace(/[^\p{L}]+/gu, ''));
  if (FRAGMENT_FORMS.some(term => compact.includes(term))) return true;
  if (SINGLE_FORMS.some(term => singles(compact).includes(term))) return true;
  const words = normalized.split(/[^\p{L}]+/u).filter(Boolean);
  // Also join single letters that were spelled out ("f i c k").
  const spelled = normalized.split(/[^\p{L}]+/u).every(part => part.length <= 1)
    ? [words.join('')] : [];
  return [...words, ...spelled].some(word => variants(word).some(form => WORD_SET.has(form)));
}

const BLOCKED_NAME_MESSAGE = 'Dieser Name enthält einen nicht zulässigen Begriff. Bitte wähle einen anderen Namen.';

module.exports = { containsBlockedTerm, BLOCKED_NAME_MESSAGE };
