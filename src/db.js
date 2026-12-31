import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

const STARTER_PASSAGES = [
  {
    title: 'Holi Festival',
    language: 'eng',
    speed: 30,
    content: `\tHoli is a festival of Hindus and is celebrated all over the country. It is the festival of colours, fun and frolic. Holi is the festival of joy and happiness. It comes in the month of March. In India, people of all the castes celebrate holi with open heart.\n\tThe festival teaches us to forget old enmities and welcome friendship with warmth. Children and elders splash coloured water and apply gulal to one another. Traditional sweets like gujiya and puran poli are prepared in almost every household and shared with neighbours.`
  },
  {
    title: 'Importance of Water',
    language: 'eng',
    speed: 30,
    content: `\tIt is a common picture, and one which we Indians are used to seeing - a big queue of buckets or water containers in front of a public tap or a water tanker. Water is one of the essentials of life, something without which life is not possible. In an ideal situation, in an ideal world, everybody would have as much water as he needs.\n\tThe problem is getting worse as more people migrate to the cities. To add to this, due to the cutting down of trees and forests, there is less greenery and consequently less rainfall. We must conserve every drop of water for our future generations.`
  },
  {
    title: 'Space Exploration',
    language: 'eng',
    speed: 40,
    content: `\tMan is adventurous by nature. His spirit of adventure and thirst for knowledge have no limits. This insatiable thirst urged him to probe the limitless space. What is space? It is a continuous limitless expanse extending in all directions. Space contains the whole universe including our planet earth, the sun, the moon and whatever there is in the known and unknown world.\n\tAfter the atomic age dawned, the space age began. Man has been using space to a great advantage. The progress in space technology and travel during the last three decades has almost been miraculous. During this period, not only several satellites but also spacecraft have been launched for communication, weather forecasting and scientific research.`
  },
  {
    title: 'Digital Literacy in India',
    language: 'eng',
    speed: 40,
    content: `\tComputers and internet connectivity have transformed the way citizens interact with public services, education and banking. Learning accurate keyboard skills helps students and office professionals complete documents faster and with higher precision.\n\tRegular typing practice builds muscle memory, reduces eye strain and increases confidence during government skill examinations. With dedicated practice every day, any learner can achieve high speed and accuracy in both English and regional languages.`
  },
  {
    title: 'Discipline and Time Management',
    language: 'eng',
    speed: 50,
    content: `\tTime is one of the most valuable resources given to human beings, because once lost it can never be recovered. Successful individuals across every profession understand the importance of planning their daily routine and prioritizing essential responsibilities.\n\tDiscipline does not restrict freedom; rather, it creates structure so that meaningful goals can be accomplished without unnecessary stress. When students allocate fixed hours for study, typing practice and rest, they notice steady improvement in concentration, speed and overall confidence. Small consistent habits practised over months produce remarkable results that occasional bursts of effort can never match.`
  },
  {
    title: 'Environmental Conservation',
    language: 'eng',
    speed: 60,
    content: `\tRapid industrialization and expanding urban centres have placed tremendous pressure on natural ecosystems across the globe. Forests are cleared for infrastructure, rivers receive untreated industrial discharge and air quality deteriorates in densely populated metropolitan regions. Addressing these environmental challenges requires coordinated action from governments, industries and responsible citizens alike.\n\tSimple everyday choices such as conserving electricity, reducing single-use plastics, planting native trees and adopting public transport contribute significantly toward ecological balance. Sustainable development is not merely an idealistic slogan; it is an urgent necessity to ensure clean water, fertile soil and breathable air for generations yet to come.`
  },
  {
    title: 'सहकाराचे महत्त्व',
    language: 'mar',
    speed: 30,
    content: `\t"विना सहकार नाही उद्धार" - एकमेकांना मदत करण्याची ही कल्पना आपल्याला काही नवी नाही. पूर्वी खेडेगावात एखाद्याच्या घरी अडचण आली तर गावातले सर्वजण त्याच्या शेतावर राबत आणि योग्य वेळात काम पार पाडत.\n\tआजच्या यंत्रयुगातील माणूस या सर्व गोष्टी विसरला आहे. पण एकता साधून तो अशक्य वाटणारी कामे शक्य करु शकेल. मोठमोठ्या योजना कोणा एकाच्या हातून साकार होणार नाहीत, त्यासाठी सर्वांचा सहभाग हवा.`
  },
  {
    title: 'मातृभाषा मराठी',
    language: 'mar',
    speed: 40,
    content: `\tमराठी ही महाराष्ट्राची राजभाषा असून तिला समृद्ध सांस्कृतिक व साहित्यिक परंपरा लाभली आहे. संत ज्ञानेश्‍वर, संत तुकाराम, समर्थ रामदास यांसारख्या संतांनी मराठी भाषेतून समाजप्रबोधनाचे महान कार्य केले. भाषेचे शुद्ध लेखन व टंकलेखन कौशल्य आत्मसात केल्यास शासकीय तसेच खाजगी क्षेत्रात रोजगाराच्या अनेक संधी उपलब्ध होतात.\n\tनियमित सरावाने टायपिंगचा वेग आणि अचूकता दोन्ही वाढते. विद्यार्थ्यांनी दररोज किमान तीस मिनिटे लक्ष केंद्रित करून सराव केल्यास परीक्षेत उत्तम यश मिळवता येते.`
  },
  {
    title: 'परिश्रम और सफलता',
    language: 'hin',
    speed: 30,
    content: `\tजीवन में सफलता प्राप्त करने के लिए नियमित परिश्रम और अनुशासन अत्यंत आवश्यक हैं। बिना मेहनत के कोई भी व्यक्ति अपने लक्ष्य को प्राप्त नहीं कर सकता। जो विद्यार्थी समय का सही उपयोग करते हैं, वे कठिन से कठिन परीक्षा में भी उत्तम अंक प्राप्त करते हैं।\n\tनिरंतर अभ्यास से टंकण गति और शुद्धता दोनों में सुधार होता है। इसलिए हमें प्रतिदिन धैर्य और लगन के साथ अभ्यास करना चाहिए।`
  },
  {
    title: 'पर्यावरण संरक्षण',
    language: 'hin',
    speed: 40,
    content: `\tप्रकृति ने हमें स्वच्छ वायु, निर्मल जल, उपजाऊ भूमि और हरे-भरे वन उपहार स्वरूप दिए हैं। परंतु बढ़ती जनसंख्या और अंधाधुंध औद्योगीकरण के कारण आज पर्यावरण प्रदूषण एक गंभीर समस्या बन गया है। वनों की कटाई से मौसम चक्र प्रभावित हो रहा है और जल संकट गहराता जा रहा है।\n\tपर्यावरण की रक्षा करना हम सभी का नैतिक कर्तव्य है। अधिक से अधिक वृक्ष लगाकर, जल की बचत करके तथा प्लास्टिक का उपयोग कम करके हम अपनी पृथ्वी को सुरक्षित और सुंदर बना सकते हैं।`
  }
];

export const ALL_SUBJECTS = [
  'eng-30',
  'eng-40',
  'eng-50',
  'eng-60',
  'mar-30',
  'mar-40',
  'hin-30',
  'hin-40'
];

const VALID_SUBJECT_SET = new Set(ALL_SUBJECTS);

export function normalizeSubjects(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const item of input) {
    const code = String(item || '').trim().toLowerCase();
    if (VALID_SUBJECT_SET.has(code) && !out.includes(code)) {
      out.push(code);
    }
  }
  return out;
}

export function parseSubjects(raw) {
  if (Array.isArray(raw)) {
    const clean = normalizeSubjects(raw);
    return clean.length > 0 ? clean : [...ALL_SUBJECTS];
  }
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    const clean = normalizeSubjects(parsed);
    return clean.length > 0 ? clean : [...ALL_SUBJECTS];
  } catch {
    return [...ALL_SUBJECTS];
  }
}

export function countWords(text) {
  const clean = String(text ?? '').trim();
  return clean ? clean.split(/\s+/).length : 0;
}

const DEFAULT_SAMARTH_PHOTO =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1976d2"/><stop offset="100%" stop-color="#0d47a1"/></linearGradient></defs><rect width="120" height="120" rx="24" fill="url(#g1)"/><text x="60" y="64" text-anchor="middle" font-family="Arial,sans-serif" font-size="38" font-weight="700" fill="#fff">SC</text><text x="60" y="92" text-anchor="middle" font-family="Arial,sans-serif" font-size="12" font-weight="700" fill="#bbdefb">SAMARTH</text></svg>`
  );

const DEFAULT_SUMIT_PHOTO =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#00897b"/><stop offset="100%" stop-color="#004d40"/></linearGradient></defs><rect width="120" height="120" rx="24" fill="url(#g2)"/><text x="60" y="64" text-anchor="middle" font-family="Arial,sans-serif" font-size="38" font-weight="700" fill="#fff">ST</text><text x="60" y="92" text-anchor="middle" font-family="Arial,sans-serif" font-size="12" font-weight="700" fill="#b2dfdb">SUMIT</text></svg>`
  );

export function initDb(dbPath) {
  const resolved = dbPath || process.env.DB_PATH || path.join(APP_ROOT, 'data', 'typing.db');
  const autoBackupPath = resolved === ':memory:' ? '' : path.join(path.dirname(resolved), 'auto-backup.json');
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  const db = new DatabaseSync(resolved);
  db._dbPath = resolved;
  db._autoBackupPath = autoBackupPath;
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      otp_hash TEXT NOT NULL DEFAULT '',
      otp_expires_at INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS institutes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      photo_data TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      institute_id TEXT NOT NULL REFERENCES institutes(id),
      password_hash TEXT NOT NULL,
      subjects TEXT NOT NULL DEFAULT '["eng-30","eng-40","eng-50","eng-60","mar-30","mar-40","hin-30","hin-40"]',
      practice_minutes INTEGER NOT NULL DEFAULT 7,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_sessions (
      token TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      institute_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS passages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      language TEXT NOT NULL CHECK(language IN ('eng', 'mar', 'hin')),
      speed INTEGER NOT NULL CHECK(speed IN (30, 40, 50, 60)),
      content TEXT NOT NULL,
      word_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      passage_id INTEGER,
      passage_title TEXT NOT NULL,
      student_id TEXT NOT NULL DEFAULT '',
      student_name TEXT NOT NULL DEFAULT 'Guest',
      institute TEXT NOT NULL DEFAULT 'GENERAL',
      language TEXT NOT NULL,
      speed INTEGER NOT NULL,
      timed TEXT NOT NULL,
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      marks INTEGER NOT NULL,
      total_marks INTEGER NOT NULL DEFAULT 40,
      mistakes INTEGER NOT NULL DEFAULT 0,
      gross_wpm INTEGER NOT NULL DEFAULT 0,
      net_wpm INTEGER NOT NULL DEFAULT 0,
      accuracy INTEGER NOT NULL DEFAULT 0,
      result_label TEXT NOT NULL,
      typed_text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Safe column migrations if upgrading an existing typing.db file
  const userCols = db.prepare(`PRAGMA table_info(users)`).all().map((c) => c.name);
  if (!userCols.includes('email')) db.exec(`ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''`);
  if (!userCols.includes('otp_hash')) db.exec(`ALTER TABLE users ADD COLUMN otp_hash TEXT NOT NULL DEFAULT ''`);
  if (!userCols.includes('otp_expires_at')) db.exec(`ALTER TABLE users ADD COLUMN otp_expires_at INTEGER NOT NULL DEFAULT 0`);

  const attemptCols = db.prepare(`PRAGMA table_info(attempts)`).all().map((c) => c.name);
  if (!attemptCols.includes('student_id')) db.exec(`ALTER TABLE attempts ADD COLUMN student_id TEXT NOT NULL DEFAULT ''`);

  const studentCols = db.prepare(`PRAGMA table_info(students)`).all().map((c) => c.name);
  if (!studentCols.includes('subjects')) {
    db.exec(
      `ALTER TABLE students ADD COLUMN subjects TEXT NOT NULL DEFAULT '["eng-30","eng-40","eng-50","eng-60","mar-30","mar-40","hin-30","hin-40"]'`
    );
  }
  if (!studentCols.includes('practice_minutes')) {
    db.exec(`ALTER TABLE students ADD COLUMN practice_minutes INTEGER NOT NULL DEFAULT 7`);
  }

  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('portal_online', '1')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('portal_duration_minutes', '0')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('portal_online_until', '')`).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('offline_message', 'Practice Portal is currently turned OFF by SURAJ PRAJAPATI. Please check back later.')`
  ).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('email_provider', 'emailjs')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('emailjs_service_id', '')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('emailjs_template_id', '')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('emailjs_public_key', '')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('resend_api_key', '')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('resend_from', '')`).run();

  const now = new Date().toISOString();

  // Seed both institutes
  const instStmt = db.prepare(`
    INSERT OR IGNORE INTO institutes (id, name, address, photo_data, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  instStmt.run(
    'SAMARTH',
    'Samarth Computer Typing Institute',
    'Ashoknagar, Satpur, Nashik',
    DEFAULT_SAMARTH_PHOTO,
    now
  );
  instStmt.run(
    'SUMIT',
    'Sumit Computer Typing Institute',
    'Pawan Nagar, Nashik',
    DEFAULT_SUMIT_PHOTO,
    now
  );

  // Ensure default admin account exists
  const adminCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (adminCount === 0) {
    const initialPwd = process.env.ADMIN_DEFAULT_PASSWORD || 'Surajnsk';
    db.prepare(
      'INSERT INTO users (username, password_hash, display_name, email, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run('admin', hashPassword(initialPwd), 'SURAJ PRAJAPATI', '', now);
  }

  // Seed 1 demo student per institute only if students table is empty
  const studentCount = db.prepare('SELECT COUNT(*) AS cnt FROM students').get().cnt;
  if (studentCount === 0) {
    const stuStmt = db.prepare(`
      INSERT INTO students (student_id, full_name, institute_id, password_hash, subjects, practice_minutes, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, 7, 1, ?)
    `);
    const allSubJson = JSON.stringify(ALL_SUBJECTS);
    stuStmt.run('SAMARTH101', 'Demo Student (Samarth)', 'SAMARTH', hashPassword('123456'), allSubJson, now);
    stuStmt.run('SUMIT101', 'Demo Student (Sumit)', 'SUMIT', hashPassword('123456'), allSubJson, now);
  }

  // Seed starter passages only when passages table is empty (auto-recover from auto-backup.json if DB file was recreated)
  const passageCount = db.prepare('SELECT COUNT(*) AS cnt FROM passages').get().cnt;
  let restoredFromAutoBackup = false;
  if (passageCount === 0 && autoBackupPath && fs.existsSync(autoBackupPath)) {
    try {
      const snap = JSON.parse(fs.readFileSync(autoBackupPath, 'utf8'));
      const snapPassages = Array.isArray(snap?.passages) ? snap.passages : [];
      if (snapPassages.length > 0) {
        const stmt = db.prepare(`
          INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const p of snapPassages) {
          if (!p?.title || !p?.content) continue;
          stmt.run(
            String(p.title),
            String(p.language || 'eng'),
            Number(p.speed || 30),
            String(p.content),
            countWords(p.content),
            p.isActive === undefined ? 1 : p.isActive ? 1 : 0,
            String(p.createdAt || now),
            String(p.updatedAt || now)
          );
        }
        restoredFromAutoBackup = true;
      }
    } catch {
      // Ignore corrupt auto-backup and fall back to starter passages
    }
  }
  if (!restoredFromAutoBackup && passageCount === 0) {
    const stmt = db.prepare(`
      INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const p of STARTER_PASSAGES) {
      stmt.run(p.title, p.language, p.speed, p.content, countWords(p.content), now, now);
    }
  }

  return db;
}
