/**
 * Built-in Marathi & Hindi Remington GAIL (Unicode / Mangal) Input Engine.
 * Mirrors Keyman / C-DAC ISM / MSCE GCC-TBC Remington GAIL keystrokes,
 * including pre-base short-i (ि via 'f'), halant removal via 'k'/'A',
 * conjuncts, rakar ('z'), reph ('Z'), Marathi ळ/ॲ/ऑ/ऱ, and composite vowels.
 */

const CONS_MAP = {
  v: '\u0905', // अ
  b: '\u0907', // इ
  m: '\u0909', // उ
  ')': '\u090B', // ऋ
  ',': '\u090F', // ए
  d: '\u0915', // क
  x: '\u0917', // ग
  p: '\u091A', // च
  N: '\u091B', // छ
  t: '\u091C', // ज
  '>': '\u091D', // झ
  V: '\u091F', // ट
  B: '\u0920', // ठ
  M: '\u0921', // ड
  '<': '\u0922', // ढ
  r: '\u0924', // त
  n: '\u0926', // द
  u: '\u0928', // न
  i: '\u092A', // प
  Q: '\u092B', // फ
  c: '\u092C', // ब
  e: '\u092E', // म
  ';': '\u092F', // य
  j: '\u0930', // र
  y: '\u0932', // ल
  G: '\u0933', // ळ
  o: '\u0935', // व
  l: '\u0938', // स
  g: '\u0939'  // ह
};

// Keys that produce half-consonants (Consonant + Halant \u094D)
const HALF_MAP = {
  D: '\u0915\u094D', // क्
  '[': '\u0916\u094D', // ख्
  X: '\u0917\u094D', // ग्
  '?': '\u0918\u094D', // घ्
  P: '\u091A\u094D', // च्
  T: '\u091C\u094D', // ज्
  '.': '\u0923\u094D', // ण्
  R: '\u0924\u094D', // त्
  F: '\u0925\u094D', // थ्
  '/': '\u0927\u094D', // ध्
  U: '\u0928\u094D', // न्
  I: '\u092A\u094D', // प्
  C: '\u092C\u094D', // ब्
  H: '\u092D\u094D', // भ्
  E: '\u092E\u094D', // म्
  Y: '\u0932\u094D', // ल्
  O: '\u0935\u094D', // व्
  "'": '\u0936\u094D', // श्
  '"': '\u0937\u094D', // ष्
  L: '\u0938\u094D', // स्
  '{': '\u0915\u094D\u0937\u094D' // क्ष्
};

const DIRECT_MAP = {
  a: '\u0902', // ं
  A: '\u093E', // ा
  k: '\u093E', // ा
  h: '\u0940', // ी
  q: '\u0941', // ु
  w: '\u0942', // ू
  '=': '\u0943', // ृ
  W: '\u0945', // ॅ
  s: '\u0947', // े
  S: '\u0948', // ै
  '+': '\u094D', // ्
  '`': '\u093C', // ़ (nukta)
  '-': ';',
  '_': '.',
  '!': '\u0964', // ।
  '@': '/',
  '#': '\u0903', // ः
  '$': '*',
  '%': '-',
  '^': '\u2018',
  '&': '\u2019',
  '*': '\u0926\u094D\u0927', // द्ध
  '(': '\u0924\u094D\u0930', // त्र
  '~': '\u0926\u094D\u092F', // द्य
  ']': ',',
  '}': '\u0926\u094D\u0935', // द्व
  '\\': '(',
  '|': ')',
  J: '\u0936\u094D\u0930', // श्र
  K: '\u091C\u094D\u091E', // ज्ञ
  ':': '\u0930\u0942', // रू
  z: '\u094D\u0930', // ्र (rakar)
  Z: '\u0930\u094D'  // र् (reph)
};

// Right-Alt (AltGr) mappings from Remington GAIL
const RALT_MAP = {
  '-': '\u091E', // ञ
  '_': '\u091E\u094D',
  '=': '+',
  '+': '=',
  b: '\u0908', // ई
  B: '\u0908\u0902',
  e: '\u0947\u0902',
  E: '\u0948\u0902',
  r: '\u0924\u094D\u0924', // त्त
  R: '\u0924\u094D\u0924\u094D',
  t: '\u091C\u094D\u0930', // ज्र
  T: '\u0924\u094D\u0930\u094D',
  y: '\u0926\u094D\u0926', // द्द
  Y: '\u0926\u094D\u092D', // द्भ
  i: '\u092B', // फ
  I: '\u092A\u094D\u0930', // प्र
  o: '\u0935\u094D\u0928', // व्न
  O: '\u0935\u094D\u0930', // व्र
  p: '\u0936', // श
  '[': '\u0916', // ख
  '{': '\u0915\u094D\u0937', // क्ष
  ']': '\u0926\u094D\u0927', // द्ध
  '}': '\u0926\u094D\u092C', // द्ब
  '\\': '\u093D', // ऽ
  '|': '\u0950', // ॐ
  a: '\u0939\u094D\u0923', // ह्ण
  A: '\u0959', // ख़
  s: '\u092D', // भ
  S: '\u0937\u094D\u091F', // ष्ट
  d: '\u0927', // ध
  D: '\u0937\u094D\u0920', // ष्ठ
  f: '\u092F\u094D', // य्
  F: '\u0925', // थ
  g: '\u0918', // घ
  G: '\u0917\u094D\u0930', // ग्र
  h: '\u0940\u0902', // ीं
  H: '\u091E\u094D\u091A', // ञ्च
  j: '\u0930\u094D\u200D', // र्‍ (Marathi eyelash ra)
  J: '\u0936\u094D', // श्
  k: '\u094D\u092F', // ्य
  K: '\u091C\u094D\u091E\u094D', // ज्ञ्
  l: '\u0938\u094D\u0924\u094D\u0930', // स्त्र
  L: '\u0938\u094D\u0930', // स्र
  ';': ';',
  ':': '\u091E\u094D\u091C', // ञ्ज
  "'": '\u0936', // श
  '"': '\u0937', // ष
  x: '\u0926\u094D\u0930', // द्र
  X: '\u095A', // ग़
  c: '\u095C', // ड़
  C: '\u095B', // ज़
  v: '\u091F\u094D', // ट्
  V: '\u091F\u094D\u091F', // ट्ट
  n: '\u0923', // ण
  N: '\u0926\u094D\u092E', // द्म
  m: '\u090A', // ऊ
  M: '\u0921\u094D\u0921', // ड्ड
  ',': '\u0901', // ँ
  '<': '\u0922\u094D\u0922', // ढ्ढ
  '.': '.',
  '>': '\u091D\u094D', // झ्
  '/': '/',
  '?': '?',
  '!': '\u0919', // ङ
  ')': '!'
};

const NUKTA_MAP = {
  '\u0928': '\u0929', // न -> ऩ
  '\u0930': '\u0931', // र -> ऱ
  '\u0933': '\u0934', // ळ -> ऴ
  '\u0915': '\u0958', // क -> क़
  '\u0916': '\u0959', // ख -> ख़
  '\u0917': '\u095A', // ग -> ग़
  '\u091C': '\u095B', // ज -> ज़
  '\u0921': '\u095C', // ड -> ड़
  '\u0922': '\u095D', // ढ -> ढ़
  '\u092B': '\u095E', // फ -> फ़
  '\u092F': '\u095F'  // य -> य़
};

const COLON_AFTER_SET = new Set([...'1234567890;,()/*-‘’“”÷×!* ']);

function isDevanagariBase(ch) {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return code >= 0x0904 && code <= 0x0939;
}

const SYLLABLE_RE =
  /((?:[\u0915-\u0939\u0958-\u095F]\u093C?\u094D[\u200C\u200D]?)*[\u0915-\u0939\u0958-\u095F]\u093C?[\u093E-\u094C\u094E\u094F\u0955-\u0957\u0962\u0963\u0901-\u0903]*)$/;

const CONS_MATRA_RE =
  /([\u0915-\u0939\u0958-\u095F]\u093C?)([\u093E-\u094C\u094E\u094F\u0955-\u0957\u0962\u0963\u0901-\u0903]+)$/;

function applyRakar(before, after) {
  if (before.endsWith('\u093F')) {
    return { handled: true, before: before.slice(0, -1) + '\u094D\u0930\u093F', after };
  }
  const m = before.match(CONS_MATRA_RE);
  if (m) {
    const idx = before.length - m[0].length;
    return { handled: true, before: before.slice(0, idx) + m[1] + '\u094D\u0930' + m[2], after };
  }
  return { handled: true, before: before + '\u094D\u0930', after };
}

function applyReph(before, after, pendingShortI) {
  if (before.endsWith('\u0907')) {
    return { handled: true, before: before.slice(0, -1) + '\u0908', after, keepPending: false };
  }
  if (pendingShortI && before.endsWith('\u093F')) {
    return { handled: true, before: before.slice(0, -1) + '\u0930\u094D\u093F', after, keepPending: true };
  }
  const match = before.match(SYLLABLE_RE);
  if (match) {
    const idx = before.length - match[1].length;
    return {
      handled: true,
      before: before.slice(0, idx) + '\u0930\u094D' + match[1],
      after,
      keepPending: false
    };
  }
  return { handled: true, before: before + '\u0930\u094D', after, keepPending: false };
}

export class RemingtonGailEngine {
  constructor() {
    // True when user typed 'f' (ि) and is about to type the consonant/conjunct
    this.pendingShortI = false;
  }

  reset() {
    this.pendingShortI = false;
  }

  /**
   * Processes one key press against (before, after) text around the selection/cursor.
   * Returns { handled: boolean, before: string, after: string }.
   */
  processKey(key, before, after, { altGr = false } = {}) {
    if (altGr) {
      const mapped = RALT_MAP[key];
      if (mapped !== undefined) {
        this.pendingShortI = false;
        return { handled: true, before: before + mapped, after };
      }
      if (/^[0-9]$/.test(key)) {
        this.pendingShortI = false;
        const indicDigit = String.fromCharCode(0x0966 + Number(key));
        return { handled: true, before: before + indicDigit, after };
      }
      return { handled: false, before, after };
    }

    // Digits 0-9 stay standard digits
    if (/^[0-9]$/.test(key)) {
      this.pendingShortI = false;
      return { handled: true, before: before + key, after };
    }

    // Space clears pending short-i
    if (key === ' ') {
      this.pendingShortI = false;
      return { handled: false, before, after };
    }

    // Pre-base short-i ('f')
    if (key === 'f') {
      this.pendingShortI = true;
      return { handled: true, before: before + '\u093F', after };
    }

    // Halant removal & vowel extensions via 'k' or 'A' (ा)
    if (key === 'k' || key === 'A') {
      if (this.pendingShortI && before.endsWith('\u094D\u093F')) {
        // e.g. f + { (क्ष्) + k -> क्षि
        const stripped = before.slice(0, -2) + '\u093F';
        this.pendingShortI = false;
        return { handled: true, before: stripped, after };
      }
      if (before.endsWith('\u094D\u200D')) {
        return { handled: true, before: before.slice(0, -2), after };
      }
      if (before.endsWith('\u094D') && isDevanagariBase(before.slice(-2, -1))) {
        return { handled: true, before: before.slice(0, -1), after };
      }
      if (before.endsWith('\u0905')) {
        return { handled: true, before: before.slice(0, -1) + '\u0906', after }; // अ + ा -> आ
      }
      this.pendingShortI = false;
      return { handled: true, before: before + '\u093E', after };
    }

    // Nukta ('`')
    if (key === '`') {
      const prevChar = before.slice(-1);
      if (NUKTA_MAP[prevChar]) {
        return { handled: true, before: before.slice(0, -1) + NUKTA_MAP[prevChar], after };
      }
      this.pendingShortI = false;
      return { handled: true, before: before + '\u093C', after };
    }

    // Half-consonants (e.g., D=क्, [=ख्, F=थ्, /=ध्, .=ण्, '=श्, "=ष्, {=क्ष्)
    if (HALF_MAP[key]) {
      const out = HALF_MAP[key];
      if (this.pendingShortI && before.endsWith('\u093F')) {
        // Keep ि after the growing cluster and keep pendingShortI active until a full consonant arrives
        return {
          handled: true,
          before: before.slice(0, -1) + out + '\u093F',
          after
        };
      }
      return { handled: true, before: before + out, after };
    }

    // Full consonants
    if (CONS_MAP[key]) {
      const out = CONS_MAP[key];
      if (this.pendingShortI && before.endsWith('\u093F')) {
        this.pendingShortI = false;
        return {
          handled: true,
          before: before.slice(0, -1) + out + '\u093F',
          after
        };
      }
      this.pendingShortI = false;
      return { handled: true, before: before + out, after };
    }

    // Conjuncts that are complete consonants: त्र, द्ध, द्य, श्र, ज्ञ, द्व
    if (key === '(' || key === '*' || key === '~' || key === 'J' || key === 'K' || key === '}') {
      const out = DIRECT_MAP[key];
      if (this.pendingShortI && before.endsWith('\u093F')) {
        this.pendingShortI = false;
        return {
          handled: true,
          before: before.slice(0, -1) + out + '\u093F',
          after
        };
      }
      this.pendingShortI = false;
      return { handled: true, before: before + out, after };
    }

    // Rakar ('z' -> \u094D\u0930) e.g. f + d + z -> क्रि, i + k + z -> प्रा
    if (key === 'z') {
      this.pendingShortI = false;
      return applyRakar(before, after);
    }

    // Halant ('+' = Shift+=) e.g. f + d + + + r -> क्ति
    if (key === '+') {
      if (before.endsWith('\u093F')) {
        this.pendingShortI = true;
        return {
          handled: true,
          before: before.slice(0, -1) + '\u094D\u093F',
          after
        };
      }
      return { handled: true, before: before + '\u094D', after };
    }

    // Reph ('Z' = Shift+z -> र्) supports post-base (oZ = र्व, loZ = सर्व) & pre-base (Zo = र्व)
    if (key === 'Z') {
      const res = applyReph(before, after, this.pendingShortI);
      this.pendingShortI = res.keepPending;
      return { handled: true, before: res.before, after: res.after };
    }

    // Composite vowel & matra rules
    if (key === 'W') {
      if (before.endsWith('\u0905')) {
        return { handled: true, before: before.slice(0, -1) + '\u0972', after }; // अ + ॅ -> ॲ
      }
      if (before.endsWith('\u0906')) {
        return { handled: true, before: before.slice(0, -1) + '\u0911', after }; // आ + ॅ -> ऑ
      }
      if (before.endsWith('\u090F')) {
        return { handled: true, before: before.slice(0, -1) + '\u090D', after }; // ए + ॅ -> ऍ
      }
      if (before.endsWith('\u093E')) {
        return { handled: true, before: before.slice(0, -1) + '\u0949', after }; // ा + ॅ -> ॉ
      }
      if (before.endsWith('\u0902')) {
        return { handled: true, before: before.slice(0, -1) + '\u0901', after }; // ं + ॅ -> ँ
      }
    }

    if (key === 's') {
      if (before.endsWith('\u0906')) {
        return { handled: true, before: before.slice(0, -1) + '\u0913', after }; // आ + े -> ओ
      }
      if (before.endsWith('\u090F')) {
        return { handled: true, before: before.slice(0, -1) + '\u0910', after }; // ए + े -> ऐ
      }
      if (before.endsWith('\u093E')) {
        return { handled: true, before: before.slice(0, -1) + '\u094B', after }; // ा + े -> ो
      }
    }

    if (key === 'S') {
      if (before.endsWith('\u0906')) {
        return { handled: true, before: before.slice(0, -1) + '\u0914', after }; // आ + ै -> औ
      }
      if (before.endsWith('\u093E')) {
        return { handled: true, before: before.slice(0, -1) + '\u094C', after }; // ा + ै -> ौ
      }
    }

    if (key === 'q' && before.endsWith('\u0909')) {
      return { handled: true, before: before.slice(0, -1) + '\u090A', after }; // उ + ु -> ऊ
    }

    if (key === 'a') {
      if (before.endsWith('\u0945')) {
        return { handled: true, before: before.slice(0, -1) + '\u0901', after }; // ॅ + ं -> ँ
      }
      if (before.endsWith('\u0949')) {
        return { handled: true, before: before.slice(0, -1) + '\u093E\u0901', after }; // ॉ + ं -> ाँ
      }
    }

    if (key === '=' && before.endsWith('\u0943')) {
      return { handled: true, before: before.slice(0, -1) + '\u0944', after }; // ृ + ृ -> ॄ
    }

    if (key === '!' && before.endsWith('\u0964')) {
      return { handled: true, before: before.slice(0, -1) + '\u0965', after }; // । -> ॥
    }

    if (key === '^' && before.endsWith('\u2018')) {
      return { handled: true, before: before.slice(0, -1) + '\u201C', after }; // ‘ -> “
    }

    if (key === '&' && before.endsWith('\u2019')) {
      return { handled: true, before: before.slice(0, -1) + '\u201D', after }; // ’ -> ”
    }

    if (key === '#' && COLON_AFTER_SET.has(before.slice(-1))) {
      this.pendingShortI = false;
      return { handled: true, before: before + ':', after };
    }

    // Remaining direct mappings
    if (DIRECT_MAP[key] !== undefined) {
      this.pendingShortI = false;
      return { handled: true, before: before + DIRECT_MAP[key], after };
    }

    return { handled: false, before, after };
  }
}

/**
 * Helper to simulate typing an entire ASCII key string through RemingtonGailEngine (used in tests).
 */
export function typeRemingtonString(input) {
  const engine = new RemingtonGailEngine();
  let buf = '';
  for (const ch of input) {
    const res = engine.processKey(ch, buf, '');
    buf = res.handled ? res.before : buf + ch;
  }
  return buf;
}

// --- C-DAC GIST Marathi (ISM Floating Keyboard Layout from user screenshot) ---
const CDAC_ISM_UNSHIFTED = {
  '`': '\u093C',
  '1': '\u0967', '2': '\u0968', '3': '\u0969', '4': '\u096A', '5': '\u096B',
  '6': '\u096C', '7': '\u096D', '8': '\u096E', '9': '\u096F', '0': '\u0966',
  '-': '\u091E', '=': '\u0943',
  q: '\u0941', w: '\u0942', e: '\u092E', r: '\u0924', t: '\u091C',
  y: '\u0932', u: '\u0928', i: '\u092A', o: '\u0935', p: '\u091A',
  '[': '\u0916\u094D\u200D', ']': ',', '\\': '.',
  a: '\u0902', s: '\u0947', d: '\u0915', f: '\u093F', g: '\u0939',
  h: '\u0940', j: '\u0930', k: '\u093E', l: '\u0938', ';': '\u092F', "'": '\u0936\u094D',
  z: '\u094D\u0930', x: '\u0917', c: '\u092C', v: '\u0905', b: '\u0907',
  n: '\u0926', m: '\u0909', ',': '\u090F', '.': '\u0923\u094D\u200D', '/': '\u0927\u094D\u200D'
};

const CDAC_ISM_SHIFTED = {
  '~': '\u0926\u094D\u092F',
  '!': '\u0964', '@': '/', '#': ':', '$': '\u0931\u094D\u200D', '%': '-',
  '^': '"', '&': "'", '*': '\u0926\u094D\u0927', '(': '\u0924\u094D\u0930', ')': '\u090B',
  '_': '.', '+': '\u094D',
  Q: '\u092B', W: '\u0945', E: '\u092E\u094D', R: '\u0924\u094D', T: '\u091C\u094D',
  Y: '\u0932\u094D', U: '\u0928\u094D', I: '\u092A\u094D', O: '\u0935\u094D', P: '\u091A\u094D',
  '{': '\u0915\u094D\u0937\u094D\u200D', '}': '\u0926\u094D\u0935', '|': '',
  A: '\u093E', S: '\u0948', D: '\u0915\u094D', F: '\u0925\u094D', G: '\u0933',
  H: '\u092D\u094D', J: '\u0936\u094D\u0930', K: '\u091C\u094D\u091E', L: '\u0938\u094D',
  ':': '\u0930\u0942', '"': '\u0937\u094D',
  Z: '\u0930\u094D', X: '\u0917\u094D', C: '\u092C\u094D', V: '\u091F', B: '\u0920',
  N: '\u091B', M: '\u0921', '<': '\u0922', '>': '\u091D', '?': '\u0918\u094D\u200D'
};

export const CDAC_KEYBOARD_ROWS = [
  [
    { key: '`', shiftKey: '~', blue: '़', red: 'द्य' },
    { key: '1', shiftKey: '!', blue: '१', red: '।' },
    { key: '2', shiftKey: '@', blue: '२', red: '/' },
    { key: '3', shiftKey: '#', blue: '३', red: ':' },
    { key: '4', shiftKey: '$', blue: '४', red: 'ऱ्‍' },
    { key: '5', shiftKey: '%', blue: '५', red: '-' },
    { key: '6', shiftKey: '^', blue: '६', red: '"' },
    { key: '7', shiftKey: '&', blue: '७', red: "'" },
    { key: '8', shiftKey: '*', blue: '८', red: 'द्ध' },
    { key: '9', shiftKey: '(', blue: '९', red: 'त्र' },
    { key: '0', shiftKey: ')', blue: '०', red: 'ऋ' },
    { key: '-', shiftKey: '_', blue: 'ञ', red: '.' },
    { key: '=', shiftKey: '+', blue: 'ृ', red: '्' }
  ],
  [
    { key: 'q', shiftKey: 'Q', blue: 'ु', red: 'फ' },
    { key: 'w', shiftKey: 'W', blue: 'ू', red: 'ॅ' },
    { key: 'e', shiftKey: 'E', blue: 'म', red: 'म्' },
    { key: 'r', shiftKey: 'R', blue: 'त', red: 'त्' },
    { key: 't', shiftKey: 'T', blue: 'ज', red: 'ज्' },
    { key: 'y', shiftKey: 'Y', blue: 'ल', red: 'ल्' },
    { key: 'u', shiftKey: 'U', blue: 'न', red: 'न्' },
    { key: 'i', shiftKey: 'I', blue: 'प', red: 'प्' },
    { key: 'o', shiftKey: 'O', blue: 'व', red: 'व्' },
    { key: 'p', shiftKey: 'P', blue: 'च', red: 'च्' },
    { key: '[', shiftKey: '{', blue: 'ख्‍', red: 'क्ष्‍' },
    { key: ']', shiftKey: '}', blue: ',', red: 'द्व' },
    { key: '\\', shiftKey: '|', blue: '.', red: '' }
  ],
  [
    { key: 'a', shiftKey: 'A', blue: 'ं', red: 'ा' },
    { key: 's', shiftKey: 'S', blue: 'े', red: 'ै' },
    { key: 'd', shiftKey: 'D', blue: 'क', red: 'क्' },
    { key: 'f', shiftKey: 'F', blue: 'ि', red: 'थ्' },
    { key: 'g', shiftKey: 'G', blue: 'ह', red: 'ळ' },
    { key: 'h', shiftKey: 'H', blue: 'ी', red: 'भ्' },
    { key: 'j', shiftKey: 'J', blue: 'र', red: 'श्र' },
    { key: 'k', shiftKey: 'K', blue: 'ा', red: 'ज्ञ' },
    { key: 'l', shiftKey: 'L', blue: 'स', red: 'स्' },
    { key: ';', shiftKey: ':', blue: 'य', red: 'रू' },
    { key: "'", shiftKey: '"', blue: 'श्', red: 'ष्' }
  ],
  [
    { key: 'z', shiftKey: 'Z', blue: '्र', red: 'र्' },
    { key: 'x', shiftKey: 'X', blue: 'ग', red: 'ग्' },
    { key: 'c', shiftKey: 'C', blue: 'ब', red: 'ब्' },
    { key: 'v', shiftKey: 'V', blue: 'अ', red: 'ट' },
    { key: 'b', shiftKey: 'B', blue: 'इ', red: 'ठ' },
    { key: 'n', shiftKey: 'N', blue: 'द', red: 'छ' },
    { key: 'm', shiftKey: 'M', blue: 'उ', red: 'ड' },
    { key: ',', shiftKey: '<', blue: 'ए', red: 'ढ' },
    { key: '.', shiftKey: '>', blue: 'ण्‍', red: 'झ' },
    { key: '/', shiftKey: '?', blue: 'ध्‍', red: 'घ्‍' }
  ]
];

export class CdacIsmMarathiEngine {
  constructor() {
    this.pendingShortI = false;
  }

  reset() {
    this.pendingShortI = false;
  }

  processKey(key, before, after, { altGr = false } = {}) {
    if (altGr) {
      const mapped = RALT_MAP[key];
      if (mapped !== undefined) {
        this.pendingShortI = false;
        return { handled: true, before: before + mapped, after };
      }
      if (/^[0-9]$/.test(key)) {
        this.pendingShortI = false;
        return { handled: true, before: before + key, after };
      }
      return { handled: false, before, after };
    }

    if (key === ' ') {
      this.pendingShortI = false;
      return { handled: false, before, after };
    }

    // Pre-base short-i ('f')
    if (key === 'f') {
      this.pendingShortI = true;
      return { handled: true, before: before + '\u093F', after };
    }

    // 'k' or 'A' (Shift+A = ा): removes halant (+ optional ZWJ) on half-consonant, turns अ->आ, or appends ा
    if (key === 'k' || key === 'A') {
      if (this.pendingShortI && before.endsWith('\u094D\u200D\u093F')) {
        this.pendingShortI = false;
        return { handled: true, before: before.slice(0, -3) + '\u093F', after };
      }
      if (this.pendingShortI && before.endsWith('\u094D\u093F')) {
        this.pendingShortI = false;
        return { handled: true, before: before.slice(0, -2) + '\u093F', after };
      }
      if (before.endsWith('\u094D\u200D') && isDevanagariBase(before.slice(-3, -2))) {
        return { handled: true, before: before.slice(0, -2), after };
      }
      if (before.endsWith('\u094D') && isDevanagariBase(before.slice(-2, -1))) {
        return { handled: true, before: before.slice(0, -1), after };
      }
      if (before.endsWith('\u0905')) {
        return { handled: true, before: before.slice(0, -1) + '\u0906', after };
      }
      this.pendingShortI = false;
      return { handled: true, before: before + '\u093E', after };
    }

    // Shift+Q ('Q' = फ): joins प->फ (including पि->फि), र->रु, उ->ऊ, else falls through to 'फ'
    if (key === 'Q') {
      if (before.endsWith('\u092A')) {
        this.pendingShortI = false;
        return { handled: true, before: before.slice(0, -1) + '\u092B', after }; // प + Q -> फ
      }
      if (before.endsWith('\u092A\u093F')) {
        this.pendingShortI = false;
        return { handled: true, before: before.slice(0, -2) + '\u092B\u093F', after }; // पि + Q -> फि
      }
      if (before.endsWith('\u0930')) {
        this.pendingShortI = false;
        return { handled: true, before: before + '\u0941', after }; // र + Q -> रु
      }
      if (before.endsWith('\u0909')) {
        this.pendingShortI = false;
        return { handled: true, before: before.slice(0, -1) + '\u090A', after }; // उ + Q -> ऊ
      }
    }

    // Nukta ('`')
    if (key === '`') {
      const prevChar = before.slice(-1);
      if (NUKTA_MAP[prevChar]) {
        return { handled: true, before: before.slice(0, -1) + NUKTA_MAP[prevChar], after };
      }
      this.pendingShortI = false;
      return { handled: true, before: before + '\u093C', after };
    }

    // Rakar ('z' -> \u094D\u0930)
    if (key === 'z') {
      this.pendingShortI = false;
      return applyRakar(before, after);
    }

    // Halant ('+' = Shift+=)
    if (key === '+') {
      if (before.endsWith('\u093F')) {
        this.pendingShortI = true;
        return { handled: true, before: before.slice(0, -1) + '\u094D\u093F', after };
      }
      return { handled: true, before: before + '\u094D', after };
    }

    // Reph ('Z' = Shift+z -> र्)
    if (key === 'Z') {
      const res = applyReph(before, after, this.pendingShortI);
      this.pendingShortI = res.keepPending;
      return { handled: true, before: res.before, after: res.after };
    }

    // Composite vowels & matras
    if (key === 'W') {
      if (before.endsWith('\u0905')) return { handled: true, before: before.slice(0, -1) + '\u0972', after }; // ॲ
      if (before.endsWith('\u0906')) return { handled: true, before: before.slice(0, -1) + '\u0911', after }; // ऑ
      if (before.endsWith('\u090F')) return { handled: true, before: before.slice(0, -1) + '\u090D', after }; // ऍ
      if (before.endsWith('\u093E')) return { handled: true, before: before.slice(0, -1) + '\u0949', after }; // ॉ
      if (before.endsWith('\u0902')) return { handled: true, before: before.slice(0, -1) + '\u0901', after }; // ँ
    }
    if (key === 's') {
      if (before.endsWith('\u0906')) return { handled: true, before: before.slice(0, -1) + '\u0913', after }; // ओ
      if (before.endsWith('\u090F')) return { handled: true, before: before.slice(0, -1) + '\u0910', after }; // ऐ
      if (before.endsWith('\u093E')) return { handled: true, before: before.slice(0, -1) + '\u094B', after }; // ो
    }
    if (key === 'S') {
      if (before.endsWith('\u0906')) return { handled: true, before: before.slice(0, -1) + '\u0914', after }; // औ
      if (before.endsWith('\u093E')) return { handled: true, before: before.slice(0, -1) + '\u094C', after }; // ौ
    }
    if (key === 'q' && before.endsWith('\u0909')) {
      return { handled: true, before: before.slice(0, -1) + '\u090A', after }; // ऊ
    }
    if (key === 'a') {
      if (before.endsWith('\u0945')) return { handled: true, before: before.slice(0, -1) + '\u0901', after };
      if (before.endsWith('\u0949')) return { handled: true, before: before.slice(0, -1) + '\u093E\u0901', after };
    }

    const mapped = CDAC_ISM_UNSHIFTED[key] ?? CDAC_ISM_SHIFTED[key];
    if (mapped === undefined) {
      return { handled: false, before, after };
    }
    if (mapped === '') {
      return { handled: true, before, after };
    }

    // Half-consonants (with ् or ्+ZWJ) keep pendingShortI active
    if (mapped.endsWith('\u094D') || mapped.endsWith('\u094D\u200D')) {
      if (this.pendingShortI && before.endsWith('\u093F')) {
        return { handled: true, before: before.slice(0, -1) + mapped + '\u093F', after };
      }
      return { handled: true, before: before + mapped, after };
    }

    // Full consonants / conjuncts complete pendingShortI
    const isConsOrConjunct =
      (mapped.length === 1 && isDevanagariBase(mapped)) ||
      (mapped.length >= 2 && isDevanagariBase(mapped[0]) && !mapped.endsWith('\u094D') && !mapped.endsWith('\u094D\u200D'));
    if (isConsOrConjunct && this.pendingShortI && before.endsWith('\u093F')) {
      this.pendingShortI = false;
      return { handled: true, before: before.slice(0, -1) + mapped + '\u093F', after };
    }

    this.pendingShortI = false;
    return { handled: true, before: before + mapped, after };
  }
}

export function typeCdacIsmString(input) {
  const engine = new CdacIsmMarathiEngine();
  let buf = '';
  for (const ch of input) {
    const res = engine.processKey(ch, buf, '');
    buf = res.handled ? res.before : buf + ch;
  }
  return buf;
}
