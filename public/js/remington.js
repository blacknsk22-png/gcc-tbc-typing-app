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

    // Rakar ('z' -> \u094D\u0930) e.g. f + d + z -> क्रि
    if (key === 'z') {
      if (before.endsWith('\u093F')) {
        this.pendingShortI = false;
        return {
          handled: true,
          before: before.slice(0, -1) + '\u094D\u0930\u093F',
          after
        };
      }
      this.pendingShortI = false;
      return { handled: true, before: before + '\u094D\u0930', after };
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

    // Reph ('Z' = Shift+z -> र्)
    if (key === 'Z') {
      if (before.endsWith('\u0907')) {
        // इ + Z -> ई
        this.pendingShortI = false;
        return { handled: true, before: before.slice(0, -1) + '\u0908', after };
      }
      // If pendingShortI is active (e.g. f + Z + d -> र्कि), keep ि after र् and wait for consonant!
      if (this.pendingShortI && before.endsWith('\u093F')) {
        return {
          handled: true,
          before: before.slice(0, -1) + '\u0930\u094D\u093F',
          after
        };
      }
      return { handled: true, before: before + '\u0930\u094D', after };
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
