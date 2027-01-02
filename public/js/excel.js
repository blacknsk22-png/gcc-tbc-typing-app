// Pure-JS Excel (.xlsx / .csv) parser & .xlsx sample workbook generator (zero external dependencies)

const VALID_SUBJECT_SET = new Set([
  'eng-30',
  'eng-40',
  'eng-50',
  'eng-60',
  'mar-30',
  'mar-40',
  'hin-30',
  'hin-40'
]);

function normalizeHeaderKey(h) {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function parseFlexibleSubjects(input, fallback = ['eng-30']) {
  if (Array.isArray(input)) {
    const out = input
      .map((x) => String(x || '').trim().toLowerCase())
      .filter((x) => VALID_SUBJECT_SET.has(x));
    return [...new Set(out)];
  }
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return [...fallback];
  if (raw === 'all' || raw === 'all subjects') return [...VALID_SUBJECT_SET];

  const found = [];
  const push = (code) => {
    if (VALID_SUBJECT_SET.has(code) && !found.includes(code)) found.push(code);
  };

  for (const part of raw.split(/[,;|/\n]+/)) {
    const token = part.trim();
    if (!token) continue;
    const direct = token.replace(/\s+/g, '-');
    if (VALID_SUBJECT_SET.has(direct)) {
      push(direct);
      continue;
    }
    let lang = null;
    if (/\b(eng|english)\b/.test(token)) lang = 'eng';
    else if (/\b(mar|marathi)\b/.test(token)) lang = 'mar';
    else if (/\b(hin|hindi)\b/.test(token)) lang = 'hin';
    const spdMatch = token.match(/\b(30|40|50|60)\b/);
    if (lang && spdMatch) {
      push(`${lang}-${spdMatch[1]}`);
    } else if (lang && !spdMatch) {
      if (lang === 'eng') ['eng-30', 'eng-40', 'eng-50', 'eng-60'].forEach(push);
      else ['30', '40'].forEach((s) => push(`${lang}-${s}`));
    }
  }
  return found.length > 0 ? found : [...fallback];
}

export function parseFlexibleDailyMinutes(input, fallbackMinutes = 0) {
  const raw = String(input ?? '').trim().toLowerCase();
  if (!raw) return fallbackMinutes;
  if (raw === '0' || raw.includes('full') || raw.includes('unlimited') || raw.includes('24')) return 0;
  if (raw.includes('1.5') || raw.includes('1:30') || (raw.includes('1') && raw.includes('30'))) return 90;
  const num = Number(raw.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return fallbackMinutes;
  if (raw.includes('min') && num >= 30) return Math.min(1440, Math.round(num));
  if (num <= 24) return Math.min(1440, Math.round(num * 60));
  return Math.min(1440, Math.round(num));
}

export function parseFlexibleInstitute(input, fallbackInstitute = 'SAMARTH') {
  const raw = String(input || '').trim().toUpperCase();
  if (!raw) return fallbackInstitute;
  if (raw.includes('SUMIT')) return 'SUMIT';
  if (raw.includes('SAMARTH')) return 'SAMARTH';
  return raw;
}

export function parseDelimitedRows(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/)[0] || '';
  const commaCnt = (firstLine.match(/,/g) || []).length;
  const semiCnt = (firstLine.match(/;/g) || []).length;
  const tabCnt = (firstLine.match(/\t/g) || []).length;
  const delimiter = tabCnt > commaCnt && tabCnt > semiCnt ? '\t' : semiCnt > commaCnt ? ';' : ',';

  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && clean[i + 1] === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c !== ''));
}

async function inflateDeflateRaw(bytes) {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const zlib = await import('node:zlib');
  return new Uint8Array(zlib.inflateRawSync(bytes));
}

function unzipReadU16(view, off) {
  return view.getUint16(off, true);
}

function unzipReadU32(view, off) {
  return view.getUint32(off, true);
}

async function unzipXlsxEntries(buffer) {
  const u8 = new Uint8Array(buffer);
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);

  // Locate End of Central Directory (EOCD: 0x06054b50)
  let eocdOff = -1;
  const minOff = Math.max(0, u8.length - 65557);
  for (let i = u8.length - 22; i >= minOff; i--) {
    if (unzipReadU32(view, i) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff < 0) throw new Error('Invalid .xlsx ZIP structure.');

  const cdCount = unzipReadU16(view, eocdOff + 10);
  const cdOffset = unzipReadU32(view, eocdOff + 16);
  const dec = new TextDecoder('utf-8');
  const files = new Map();

  let ptr = cdOffset;
  for (let idx = 0; idx < cdCount; idx++) {
    if (unzipReadU32(view, ptr) !== 0x02014b50) break;
    const method = unzipReadU16(view, ptr + 10);
    const compSize = unzipReadU32(view, ptr + 20);
    const nameLen = unzipReadU16(view, ptr + 28);
    const extraLen = unzipReadU16(view, ptr + 30);
    const commentLen = unzipReadU16(view, ptr + 32);
    const localHeaderOff = unzipReadU32(view, ptr + 42);
    const fileName = dec.decode(u8.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (fileName.endsWith('/')) continue;
    const lNameLen = unzipReadU16(view, localHeaderOff + 26);
    const lExtraLen = unzipReadU16(view, localHeaderOff + 28);
    const dataStart = localHeaderOff + 30 + lNameLen + lExtraLen;
    const compressed = u8.subarray(dataStart, dataStart + compSize);

    let raw;
    if (method === 0) raw = compressed;
    else if (method === 8) raw = await inflateDeflateRaw(compressed);
    else continue;

    files.set(fileName.replace(/^\/+/, ''), raw);
  }
  return files;
}

function unescapeXml(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

function colRefToIndex(ref) {
  const letters = String(ref || '').replace(/[0-9]+$/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseSharedStringsXml(xmlText) {
  const items = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xmlText)) !== null) {
    const tParts = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tm;
    while ((tm = tRe.exec(m[1])) !== null) {
      tParts.push(unescapeXml(tm[1]));
    }
    items.push(tParts.join(''));
  }
  return items;
}

function parseSheetXmlToRows(sheetXml, sharedStrings) {
  const rows = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(sheetXml)) !== null) {
    const rowArr = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let fallbackCol = 0;
    while ((cm = cellRe.exec(rm[1])) !== null) {
      const attrs = cm[1] || '';
      const body = cm[2] || '';
      const rMatch = attrs.match(/\br="([A-Za-z]+\d+)"/);
      const colIdx = rMatch ? colRefToIndex(rMatch[1]) : fallbackCol;
      fallbackCol = colIdx + 1;
      while (rowArr.length <= colIdx) rowArr.push('');

      const tMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = tMatch ? tMatch[1] : '';
      let val = '';
      if (cellType === 'inlineStr') {
        const tParts = [];
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRe.exec(body)) !== null) tParts.push(unescapeXml(tm[1]));
        val = tParts.join('');
      } else {
        const vMatch = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        const rawV = vMatch ? unescapeXml(vMatch[1]) : '';
        if (cellType === 's') {
          val = sharedStrings[Number(rawV)] ?? '';
        } else if (cellType === 'b') {
          val = rawV === '1' ? '1' : '0';
        } else {
          val = rawV;
        }
      }
      rowArr[colIdx] = String(val).trim();
    }
    if (rowArr.some((c) => c !== '')) rows.push(rowArr);
  }
  return rows;
}

export async function parseExcelBufferToRows(arrayBuffer, fileName = '') {
  const u8 = new Uint8Array(arrayBuffer);
  // Check legacy binary OLE2 (.xls)
  if (u8.length >= 4 && u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0) {
    throw new Error('Old .xls (97-2003) binary format detected. Excel mein "Save As -> Excel Workbook (.xlsx)" ya "CSV (.csv)" save karke upload karein.');
  }

  // PKZIP (.xlsx)
  if (u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4b) {
    const dec = new TextDecoder('utf-8');
    const files = await unzipXlsxEntries(arrayBuffer);
    const ssXml = files.get('xl/sharedStrings.xml') ? dec.decode(files.get('xl/sharedStrings.xml')) : '';
    const sharedStrings = ssXml ? parseSharedStringsXml(ssXml) : [];

    let sheetPath = 'xl/worksheets/sheet1.xml';
    if (!files.has(sheetPath)) {
      const wbXml = files.get('xl/workbook.xml') ? dec.decode(files.get('xl/workbook.xml')) : '';
      const relsXml = files.get('xl/_rels/workbook.xml.rels') ? dec.decode(files.get('xl/_rels/workbook.xml.rels')) : '';
      const ridMatch = wbXml.match(/<sheet\b[^>]*r:id="([^"]+)"/);
      if (ridMatch && relsXml) {
        const targetMatch = relsXml.match(new RegExp(`Id="${ridMatch[1]}"[^>]*Target="([^"]+)"`));
        if (targetMatch) {
          sheetPath = targetMatch[1].startsWith('xl/') ? targetMatch[1] : `xl/${targetMatch[1].replace(/^\/+/, '')}`;
        }
      }
      if (!files.has(sheetPath)) {
        const anySheet = Array.from(files.keys()).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k));
        if (anySheet) sheetPath = anySheet;
      }
    }
    const sheetBytes = files.get(sheetPath);
    if (!sheetBytes) throw new Error('Worksheet data not found inside .xlsx file.');
    return parseSheetXmlToRows(dec.decode(sheetBytes), sharedStrings);
  }

  const text = new TextDecoder('utf-8').decode(u8);
  // HTML table exported as .xls
  if (/<table\b/i.test(text) && (fileName.toLowerCase().endsWith('.xls') || fileName.toLowerCase().endsWith('.html'))) {
    const rows = [];
    const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let tr;
    while ((tr = trRe.exec(text)) !== null) {
      const cells = [];
      const tdRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let td;
      while ((td = tdRe.exec(tr[1])) !== null) {
        cells.push(unescapeXml(td[1].replace(/<[^>]+>/g, ' ')).trim());
      }
      if (cells.some((c) => c !== '')) rows.push(cells);
    }
    if (rows.length > 0) return rows;
  }

  return parseDelimitedRows(text);
}

const FIELD_ALIASES = {
  studentId: ['studentid', 'id', 'loginid', 'userid', 'rollno', 'stuid'],
  fullName: ['fullname', 'name', 'studentname', 'stuname'],
  institute: ['institute', 'instituteid', 'branch', 'class', 'center', 'inst'],
  password: ['password', 'pass', 'pwd', 'pin'],
  subjects: ['subjects', 'subject', 'course', 'courses'],
  dailyHours: ['dailyhours', 'dailytime', 'hours', 'dailyaccessminutes', 'practicetime', 'time'],
  totalFees: ['totalfees', 'fees', 'totalcoursefees', 'coursefees', 'total'],
  paidFees: ['paidfees', 'paid', 'firstinstallment', '1stinstallment', 'initialpaid', 'advance', 'feespaid'],
  paymentMode: ['paymentmode', 'mode', 'paymode'],
  backspaceAllowed: ['backspace', 'backspaceallowed', 'bksp', 'backspaceonoff'],
  isHandicap: ['handicap', 'ishandicap', 'handicapped', 'pwd', 'divyang', 'handicapstatus'],
  isActive: ['active', 'status', 'enabled', 'isactive']
};

export function mapExcelRowsToStudents(rows, defaults = {}) {
  if (!Array.isArray(rows) || rows.length < 2) {
    throw new Error('Excel sheet mein header row aur kam se kam 1 student row hona zaroori hai.');
  }

  const headers = rows[0].map(normalizeHeaderKey);
  const colIndex = {};
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    const idx = headers.findIndex((h) => aliases.includes(h));
    if (idx !== -1) colIndex[field] = idx;
  }

  if (colIndex.studentId === undefined || colIndex.fullName === undefined) {
    throw new Error('Excel sheet mein "Student ID" aur "Full Name" columns zaroori hain.');
  }

  const defaultInst = parseFlexibleInstitute(defaults.instituteId || 'SAMARTH');
  const defaultPwd = String(defaults.password || '').trim();
  const defaultSubjects = Array.isArray(defaults.subjects) && defaults.subjects.length > 0 ? defaults.subjects : ['eng-30'];
  const defaultDaily = Number(defaults.dailyAccessMinutes) || 0;
  const defaultBackspace = defaults.backspaceAllowed === undefined ? false : Boolean(defaults.backspaceAllowed);
  const defaultHandicap = Boolean(defaults.isHandicap);

  const items = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || !row.some((c) => String(c || '').trim() !== '')) continue;

    const get = (field) => (colIndex[field] !== undefined ? String(row[colIndex[field]] ?? '').trim() : '');
    const studentId = get('studentId').toUpperCase();
    const fullName = get('fullName');
    const instituteId = parseFlexibleInstitute(get('institute'), defaultInst);
    const password = get('password') || defaultPwd;
    const subjects = parseFlexibleSubjects(get('subjects'), defaultSubjects);
    const dailyAccessMinutes = parseFlexibleDailyMinutes(get('dailyHours'), defaultDaily);
    const totalFees = Math.max(0, Math.round(Number(get('totalFees').replace(/[^0-9.-]/g, '') || 0)));
    const initialPaidAmount = Math.max(0, Math.round(Number(get('paidFees').replace(/[^0-9.-]/g, '') || 0)));
    const initialPaymentMode = get('paymentMode') || 'Cash';
    const rawBksp = get('backspaceAllowed').toLowerCase();
    const backspaceAllowed = rawBksp === '' ? defaultBackspace : !['no', '0', 'false', 'off', 'disable', 'disabled'].includes(rawBksp);
    const rawHandicap = get('isHandicap').toLowerCase();
    const isHandicap = rawHandicap === '' ? defaultHandicap : ['yes', 'y', '1', 'true', 'on', 'handicap', 'handicapped', 'pwd', 'divyang'].includes(rawHandicap);
    const rawActive = get('isActive').toLowerCase();
    const isActive = rawActive === '' ? true : !['no', '0', 'false', 'block', 'blocked', 'inactive'].includes(rawActive);

    const errors = [];
    if (studentId.length < 3) errors.push('Student ID min 3 chars');
    if (!fullName) errors.push('Full Name missing');
    if (!['SAMARTH', 'SUMIT'].includes(instituteId)) errors.push('Institute must be SAMARTH or SUMIT');
    if (password.length < 4) errors.push('Password min 4 chars');
    if (subjects.length === 0) errors.push('No valid subjects');
    if (initialPaidAmount > totalFees) errors.push('Paid Fees > Total Fees');

    items.push({
      rowNumber: r + 1,
      studentId,
      fullName,
      instituteId,
      password,
      subjects,
      dailyAccessMinutes,
      totalFees,
      initialPaidAmount,
      initialPaymentMode,
      backspaceAllowed,
      isHandicap,
      practiceMinutes: isHandicap ? 10 : 7,
      isActive,
      error: errors.join(', ')
    });
  }
  return items;
}

// --- Sample .xlsx Generator (Valid Stored-ZIP OOXML Workbook) ---
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function colIndexToLetters(idx) {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildZipStored(entries) {
  const enc = new TextEncoder();
  const parts = [];
  const cdParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBytes = enc.encode(name);
    const dataBytes = enc.encode(content);
    const crc = crc32(dataBytes);

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true); // stored
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);

    parts.push(lh, dataBytes);
    cdParts.push(cd);
    offset += lh.length + dataBytes.length;
  }

  const cdLen = cdParts.reduce((s, a) => s + a.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdLen, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + cdLen + eocd.length);
  let pos = 0;
  for (const p of [...parts, ...cdParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

export const SAMPLE_EXCEL_ROWS = [
  ['Student ID', 'Full Name', 'Institute', 'Password', 'Subjects', 'Daily Hours', 'Total Fees', 'Paid Fees', 'Payment Mode', 'Backspace', 'Handicap', 'Active'],
  ['SAMARTH201', 'Aarav Sharma', 'SAMARTH', 'pass1234', 'English 30, Marathi 30', '2 Hr', 4000, 1500, 'Cash', 'Yes', 'No', 'Yes'],
  ['SUMIT201', 'Neha Kulkarni', 'SUMIT', 'pass5678', 'English 40, Hindi 30', 'Full Day', 3500, 3500, 'UPI / Online', 'No', 'Yes', 'Yes']
];

export function buildSampleCsvText() {
  return SAMPLE_EXCEL_ROWS.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
}

export function buildSampleXlsxUint8Array(rows = SAMPLE_EXCEL_ROWS) {
  const sheetRowsXml = rows
    .map((row, rIdx) => {
      const cellsXml = row
        .map((val, cIdx) => {
          const ref = `${colIndexToLetters(cIdx)}${rIdx + 1}`;
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}"><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(val)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    })
    .join('');

  return buildZipStored([
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '</Types>'
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>'
    },
    {
      name: 'xl/workbook.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="Students" sheetId="1" r:id="rId1"/></sheets>' +
        '</workbook>'
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '</Relationships>'
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        `<sheetData>${sheetRowsXml}</sheetData>` +
        '</worksheet>'
    }
  ]);
}
