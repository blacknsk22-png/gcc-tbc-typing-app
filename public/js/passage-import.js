/**
 * Page-wise Word (.docx) and PDF (.pdf) Speed Passage Importer & Validator.
 * Rule: 1 Page = 1 Speed Passage. Preserves English, Marathi & Hindi Unicode text.
 */

export function normalizeFingerprint(text = '') {
  return String(text || '')
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function readU16(view, off) {
  return view.getUint16(off, true);
}

function readU32(view, off) {
  return view.getUint32(off, true);
}

async function inflateRawBytes(bytes) {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const zlib = await import('node:zlib');
  return new Uint8Array(zlib.inflateRawSync(bytes));
}

export async function unzipDocxEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocdOff = -1;
  const searchStart = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= searchStart; i--) {
    if (readU32(view, i) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff < 0) {
    throw new Error('Invalid .docx file (ZIP directory not found).');
  }
  const cdCount = readU16(view, eocdOff + 10);
  const cdOffset = readU32(view, eocdOff + 16);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map();
  let ptr = cdOffset;
  for (let i = 0; i < cdCount; i++) {
    if (ptr + 46 > bytes.length || readU32(view, ptr) !== 0x02014b50) break;
    const method = readU16(view, ptr + 10);
    const compSize = readU32(view, ptr + 20);
    const nameLen = readU16(view, ptr + 28);
    const extraLen = readU16(view, ptr + 30);
    const commentLen = readU16(view, ptr + 32);
    const localHeaderOff = readU32(view, ptr + 42);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name !== 'word/document.xml') continue;
    const lNameLen = readU16(view, localHeaderOff + 26);
    const lExtraLen = readU16(view, localHeaderOff + 28);
    const dataStart = localHeaderOff + 30 + lNameLen + lExtraLen;
    const compData = bytes.subarray(dataStart, dataStart + compSize);
    if (method === 0) {
      entries.set(name, decoder.decode(compData));
    } else if (method === 8) {
      const inflated = await inflateRawBytes(compData);
      entries.set(name, decoder.decode(inflated));
    } else {
      throw new Error(`Unsupported compression method (${method}) in .docx file.`);
    }
  }
  return entries;
}

/**
 * Splits a WordprocessingML `word/document.xml` string into page-wise text strings.
 * Handles explicit page breaks, lastRenderedPageBreak, pageBreakBefore, and section breaks.
 */
export function extractPagesFromDocxXml(xmlString) {
  const xml = String(xmlString || '');
  const bodyMatch = xml.match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i);
  const bodyXml = bodyMatch ? bodyMatch[1] : xml;

  const pages = [];
  let currentParas = [];
  let currentLine = '';

  const flushLine = () => {
    currentParas.push(currentLine);
    currentLine = '';
  };

  const flushPage = () => {
    if (currentLine.length > 0) flushLine();
    pages.push(currentParas.join('\n').replace(/^\n+|\n+$/g, ''));
    currentParas = [];
  };

  // Iterate through every <w:p> paragraph cleanly
  const pRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
  let pm;
  while ((pm = pRegex.exec(bodyXml)) !== null) {
    const pInner = pm[1];
    const pPrMatch = pInner.match(/<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>/i);
    const pPr = pPrMatch ? pPrMatch[1] : '';

    // Paragraph-level pageBreakBefore starts a new page BEFORE this paragraph
    const hasBreakBefore =
      /<w:pageBreakBefore\b(?![^>]*w:val=["'](?:0|false|off)["'])[^>]*\/?>/i.test(pPr);
    if (hasBreakBefore && (currentParas.length > 0 || currentLine.trim().length > 0)) {
      flushPage();
    }

    // Walk text tokens, tabs, breaks, and page breaks inside the paragraph in exact order
    const tokRegex =
      /<w:lastRenderedPageBreak\b[^>]*\/?>|<w:br\b[^>]*\/?>|<w:tab\b[^>]*\/?>|<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi;
    let tm;
    while ((tm = tokRegex.exec(pInner)) !== null) {
      const full = tm[0];
      if (/^<w:lastRenderedPageBreak/i.test(full)) {
        if (currentParas.length > 0 || currentLine.trim().length > 0) {
          flushPage();
        }
      } else if (/^<w:br\b/i.test(full)) {
        if (/w:type=["']page["']/i.test(full)) {
          flushPage();
        } else {
          flushLine();
        }
      } else if (/^<w:tab\b/i.test(full)) {
        currentLine += '\t';
      } else if (tm[1] !== undefined) {
        currentLine += decodeXmlEntities(tm[1]);
      }
    }

    flushLine();

    // Paragraph-level section break (<w:sectPr>) ends current page
    if (/<w:sectPr\b/i.test(pPr)) {
      flushPage();
    }
  }

  if (currentParas.length > 0 || currentLine.trim().length > 0) {
    flushPage();
  }

  return pages.map((text, idx) => ({
    pageNumber: idx + 1,
    text: String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/[ \t]+$/gm, ''),
    isScanned: false
  }));
}

export async function extractPagesFromDocxBuffer(arrayBuffer) {
  const entries = await unzipDocxEntries(arrayBuffer);
  const docXml = entries.get('word/document.xml');
  if (!docXml) {
    throw new Error('word/document.xml not found inside .docx file.');
  }
  return extractPagesFromDocxXml(docXml);
}

function loadExternalScript(src) {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('Browser environment required for dynamic script loading.'));
      return;
    }
    const existing = document.querySelector(`script[data-dynamic-src="${src}"]`);
    if (existing && existing.dataset.loaded === '1') {
      resolve();
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.dataset.dynamicSrc = src;
    s.onload = () => {
      s.dataset.loaded = '1';
      resolve();
    };
    s.onerror = () => reject(new Error(`Failed to load library from ${src}`));
    document.head.appendChild(s);
  });
}

async function ensurePdfJsLoaded() {
  if (globalThis.pdfjsLib) return globalThis.pdfjsLib;
  await loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
  if (!globalThis.pdfjsLib) {
    throw new Error('PDF reader library failed to initialize.');
  }
  globalThis.pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  return globalThis.pdfjsLib;
}

export async function extractPagesFromPdfBuffer(arrayBuffer, onProgress = () => {}) {
  const pdfjs = await ensurePdfJsLoaded();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdfDoc = await loadingTask.promise;
  const numPages = pdfDoc.numPages;
  const pages = [];

  for (let pNum = 1; pNum <= numPages; pNum++) {
    onProgress({ stage: 'pdf', current: pNum, total: numPages });
    const page = await pdfDoc.getPage(pNum);
    const tc = await page.getTextContent({ normalizeWhitespace: false });
    const items = (tc.items || []).filter((it) => typeof it.str === 'string');

    // Group items by baseline Y coordinate (tolerance 4px)
    const lines = [];
    for (const it of items) {
      if (!it.str && !it.hasEOL) continue;
      const x = Number(it.transform?.[4] ?? 0);
      const y = Number(it.transform?.[5] ?? 0);
      let line = lines.find((l) => Math.abs(l.y - y) <= 4);
      if (!line) {
        line = { y, items: [] };
        lines.push(line);
      }
      if (it.str) line.items.push({ x, str: it.str, width: Number(it.width || 0) });
    }
    lines.sort((a, b) => b.y - a.y);

    const textLines = [];
    let minLeftX = Infinity;
    for (const l of lines) {
      l.items.sort((a, b) => a.x - b.x);
      if (l.items.length > 0 && l.items[0].x < minLeftX) minLeftX = l.items[0].x;
    }

    for (const l of lines) {
      if (l.items.length === 0) continue;
      let built = '';
      let prevEndX = null;
      for (const it of l.items) {
        if (prevEndX !== null && it.x - prevEndX > 2 && !built.endsWith(' ') && !it.str.startsWith(' ')) {
          built += ' ';
        }
        built += it.str;
        prevEndX = it.x + it.width;
      }
      const cleaned = built.replace(/[ \t]+$/g, '').trimStart();
      if (!cleaned) continue;
      // Preserve paragraph Tab indent when first line starts noticeably right of left margin
      const isIndented = Number.isFinite(minLeftX) && l.items[0].x - minLeftX >= 14;
      textLines.push(isIndented ? `\t${cleaned}` : cleaned);
    }

    const joined = textLines.join('\n').trim();
    const isScanned = joined.replace(/\s+/g, '').length < 15;
    pages.push({
      pageNumber: pNum,
      text: textLines.join('\n'),
      isScanned
    });
  }

  return { pages, pdfDoc };
}

export async function runOcrOnPdfPage(pdfDoc, pageNumber, language = 'eng', onProgress = () => {}) {
  if (!globalThis.Tesseract) {
    await loadExternalScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
  }
  const tessLang = language === 'mar' ? 'mar' : language === 'hin' ? 'hin' : 'eng';
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 2.0 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  await page.render({ canvasContext: ctx, viewport }).promise;

  const result = await globalThis.Tesseract.recognize(canvas, tessLang, {
    logger: (m) => {
      if (m.status === 'recognizing text') {
        onProgress({ pageNumber, progress: Math.round((m.progress || 0) * 100) });
      }
    }
  });
  return String(result?.data?.text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

export function deriveTitleFromPage(text, pageNumber, fileBaseName = 'Passage') {
  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length > 0 && lines[0].length <= 68 && lines.length > 1) {
    return lines[0];
  }
  const cleanBase = String(fileBaseName || 'Passage').replace(/\.[^.]+$/, '').trim() || 'Passage';
  return `${cleanBase} — Page ${pageNumber}`;
}

export function detectMultiplePassagesOnPage(text) {
  const matches = String(text || '').match(
    /(?:^|\n)\s*(?:passage|speed\s*passage|उतारा|गद्यांश|परिच्छेद)\s*(?:#|no\.?|क्रमांक)?\s*\d+/gi
  );
  if (matches && matches.length >= 2) {
    return `Detected ${matches.length} passage headings on a single page.`;
  }
  return '';
}

export function validateImportedPassage(pageObj, { language = 'eng', existingFingerprints = new Set(), seenInBatch = new Set() } = {}) {
  const rawText = String(pageObj?.text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const trimmed = rawText.trim();
  const warnings = [];
  const errors = [];

  if (!trimmed) {
    if (pageObj?.isScanned) {
      return {
        status: 'SCANNED',
        selected: false,
        wordCount: 0,
        avgWordLength: 0,
        minWordLength: 0,
        maxWordLength: 0,
        warnings: ['Image/scanned PDF page detected. Run OCR to extract text.'],
        errors: []
      };
    }
    return {
      status: 'EMPTY',
      selected: false,
      wordCount: 0,
      avgWordLength: 0,
      minWordLength: 0,
      maxWordLength: 0,
      warnings: ['Blank/empty page — skipped automatically.'],
      errors: []
    };
  }

  if (/\uFFFD/.test(trimmed)) {
    errors.push('Invalid/corrupted characters detected (encoding issue).');
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const wordCount = tokens.length;
  const lengths = tokens.map((t) => t.replace(/^[("'“‘]+|[.,;:!?"')\]”’]+$/g, '').length).filter((n) => n > 0);
  const totalLen = lengths.reduce((a, b) => a + b, 0);
  const avgWordLength = lengths.length > 0 ? Number((totalLen / lengths.length).toFixed(1)) : 0;
  const minWordLength = lengths.length > 0 ? Math.min(...lengths) : 0;
  const maxWordLength = lengths.length > 0 ? Math.max(...lengths) : 0;

  if (wordCount < 10) {
    errors.push(`Too short (${wordCount} words). Minimum 10 words expected.`);
  }

  const multiMsg = detectMultiplePassagesOnPage(rawText);
  if (multiMsg) {
    errors.push(multiMsg);
  }

  // Script / Language validation
  const lettersOnly = trimmed.replace(/[^\p{L}]/gu, '');
  const devanagariChars = (trimmed.match(/[\u0900-\u097F]/g) || []).length;
  const latinChars = (trimmed.match(/[A-Za-z]/g) || []).length;
  if (lettersOnly.length >= 10) {
    if (language === 'eng' && latinChars / lettersOnly.length < 0.6) {
      errors.push('Language mismatch: expected English (Latin) text.');
    } else if ((language === 'mar' || language === 'hin') && devanagariChars / lettersOnly.length < 0.5) {
      errors.push('Language mismatch: expected Devanagari (Marathi/Hindi) Unicode text.');
    }
  }

  const fp = normalizeFingerprint(rawText);
  if (existingFingerprints.has(fp)) {
    return {
      status: 'DUPLICATE',
      selected: false,
      wordCount,
      avgWordLength,
      minWordLength,
      maxWordLength,
      warnings: ['Already exists in database — skipped to prevent duplicate.'],
      errors: []
    };
  }
  if (seenInBatch.has(fp)) {
    return {
      status: 'DUPLICATE',
      selected: false,
      wordCount,
      avgWordLength,
      minWordLength,
      maxWordLength,
      warnings: ['Duplicate of another page in this file — skipped.'],
      errors: []
    };
  }
  seenInBatch.add(fp);

  if (pageObj?.isScanned && wordCount < 15) {
    warnings.push('Low text — may be scanned PDF page. Run OCR if needed.');
  }

  const status = errors.length > 0 ? 'ERROR' : 'OK';
  return {
    status,
    selected: status === 'OK',
    wordCount,
    avgWordLength,
    minWordLength,
    maxWordLength,
    warnings,
    errors
  };
}
