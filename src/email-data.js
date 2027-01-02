import { diffWordsWithSpace } from './diff.js';

/**
 * Exact 17 attachment filenames from the reference GCC-TBC Email Practice dialogs.
 */
export const ATTACHMENT_FILES = [
  'Work file.pdf',
  'Meeting Details.xls',
  'Imp Documents.doc',
  'Invitation Card.pdf',
  'Load Document.xls',
  'Passport Photo.png',
  'Application.doc',
  'Delivery.xls',
  'Invoice.pdf',
  'Online Receipt.pdf',
  'Brochure.pdf',
  'E Certificate.doc',
  'Order List.xls',
  'User.png',
  'project.zip',
  'Agreement.pdf',
  'Demo.png'
];

export const EMAIL_TOTAL_MARKS = 5;
export const EMAIL_PASS_MARKS = 2.5;

/**
 * Starter Email Practice Questions for all GCC-TBC subjects (eng-30/40, mar-30/40, hin-30/40).
 * 30 WPM format: TO, Subject, Message, 1 Attachment, SEND (Total = 5 marks)
 * 40 WPM format: TO, CC, BCC, Subject, Message, 2 Attachments, SEND (Total = 5 marks)
 */
export const STARTER_EMAIL_QUESTIONS = [
  // ---- HINDI 30 WPM ----
  {
    language: 'hin',
    speed: 30,
    toEmail: 'karale@typingexam.in',
    ccEmail: '',
    bccEmail: '',
    subject: 'टंकलेखन मशीन खरीद ने के बारे में।',
    message:
      'महोदय,\nआपका पत्र मिला धन्यवाद। हम आपका पत्र पढ़कर हमें याद आया की हमारे बजार में आज तक सिर्फ इंग्रजी, हिंदी टायपिंग मशीन थी। और आज मराठी टंकलेखन के लिए लडके क्लास को बहुत आ रहे है इसीलिए आपकी लक्की मराठी टंकलेखन मशीन खरीदेंगे।',
    attachment: 'Work file.pdf',
    attachment2: ''
  },
  {
    language: 'hin',
    speed: 30,
    toEmail: 'manager@sunrisebooks.in',
    ccEmail: '',
    bccEmail: '',
    subject: 'किताबों के ऑर्डर के संबंध में।',
    message:
      'महोदय,\nकृपया हमारे विद्यालय के पुस्तकालय के लिए कक्षा दसवीं की पचास हिंदी एवं अंग्रेजी पाठ्यपुस्तकें शीघ्र भिजवाने की कृपा करें। बिल की राशि भुगतान के लिए तैयार है।',
    attachment: 'Order List.xls',
    attachment2: ''
  },
  {
    language: 'hin',
    speed: 30,
    toEmail: 'office@nashiktech.com',
    ccEmail: '',
    bccEmail: '',
    subject: 'बैठक की सूचना भेजने बाबत।',
    message:
      'प्रिय महोदय,\nआगामी सोमवार सुबह ग्यारह बजे कार्यालय के सभागार में मासिक समीक्षा बैठक आयोजित की गई है। सभी विभाग प्रमुख कृपया समय पर उपस्थित रहें और अपनी रिपोर्ट साथ लाएँ।',
    attachment: 'Meeting Details.xls',
    attachment2: ''
  },
  {
    language: 'hin',
    speed: 30,
    toEmail: 'hr@modernacademy.edu',
    ccEmail: '',
    bccEmail: '',
    subject: 'नौकरी के आवेदन के संबंध में।',
    message:
      'महोदय,\nआपके द्वारा प्रकाशित विज्ञापन के अनुसार मैं कंप्यूटर ऑपरेटर पद के लिए आवेदन प्रस्तुत कर रहा हूँ। मेरी शैक्षणिक योग्यता और कार्य अनुभव का विवरण संलग्न फाइल में दिया गया है।',
    attachment: 'Application.doc',
    attachment2: ''
  },
  {
    language: 'hin',
    speed: 30,
    toEmail: 'accounts@citytraders.in',
    ccEmail: '',
    bccEmail: '',
    subject: 'ऑनलाइन भुगतान रसीद भेजने बाबत।',
    message:
      'महोदय,\nहमने पिछले माह के बिल संख्या 245 का पूरा भुगतान ऑनलाइन माध्यम से कर दिया है। कृपया भुगतान की पुष्टि करें और रसीद अपने रिकॉर्ड के लिए सुरक्षित रखें।',
    attachment: 'Online Receipt.pdf',
    attachment2: ''
  },

  // ---- HINDI 40 WPM (TO + CC + BCC + Subject + Message + 2 Attachments) ----
  {
    language: 'hin',
    speed: 40,
    toEmail: 'director@globalprints.in',
    ccEmail: 'events@globalprints.in',
    bccEmail: 'audit@cityoffice.in',
    subject: 'वार्षिक सम्मेलन के निमंत्रण पत्र के बारे में।',
    message:
      'आदरणीय महोदय,\nहमें यह सूचित करते हुए अत्यंत हर्ष हो रहा है कि हमारे संस्थान का वार्षिक सम्मेलन दिनांक 15 मार्च को सभागार में आयोजित किया जाएगा। इस अवसर पर अनेक वरिष्ठ अधिकारी और विशेषज्ञ उपस्थित रहेंगे। कृपया अपना मूल्यवान समय निकालकर कार्यक्रम की शोभा बढ़ाएँ। कार्यक्रम की संपूर्ण रूपरेखा संलग्न निमंत्रण पत्र में दी गई है।',
    attachment: 'Invitation Card.pdf',
    attachment2: 'Meeting Details.xls'
  },
  {
    language: 'hin',
    speed: 40,
    toEmail: 'support@smartcomputers.in',
    ccEmail: 'dispatch@smartcomputers.in',
    bccEmail: 'accounts@cityoffice.in',
    subject: 'कंप्यूटर सामग्री के बिल एवं डिलीवरी के विषय में।',
    message:
      'महोदय,\nपिछले सप्ताह हमने आपके स्टोर से दस कंप्यूटर मॉनिटर और कीबोर्ड का ऑर्डर दिया था। कृपया बताएं कि उक्त सामग्री की डिलीवरी हमारे पते पर कब तक प्राप्त होगी। साथ ही जीएसटी बिल की प्रति भी हमें शीघ्र ईमेल द्वारा भिजवाने की व्यवस्था करें ताकि लेखा विभाग में समय पर भुगतान प्रक्रिया पूर्ण की जा सके।',
    attachment: 'Invoice.pdf',
    attachment2: 'Delivery.xls'
  },
  {
    language: 'hin',
    speed: 40,
    toEmail: 'info@vidyasagar.org',
    ccEmail: 'principal@vidyasagar.org',
    bccEmail: 'office@typingexam.in',
    subject: 'नए प्रशिक्षण पाठ्यक्रम की जानकारी एवं ब्रोशर।',
    message:
      'प्रिय सर,\nहम अपने प्रशिक्षण केंद्र में आगामी सत्र से हिंदी और अंग्रेजी टाइपिंग के साथ बेसिक कंप्यूटर प्रशिक्षण का नया बैच प्रारंभ कर रहे हैं। छात्रों की सुविधा के लिए सभी विषयों की समय-सारणी और शुल्क विवरण संलग्न ब्रोशर में उपलब्ध है। कृपया इसे अपने सूचना पटल पर प्रदर्शित करने की कृपा करें।',
    attachment: 'Brochure.pdf',
    attachment2: 'Online Receipt.pdf'
  },

  // ---- MARATHI 30 WPM ----
  {
    language: 'mar',
    speed: 30,
    toEmail: 'office@typingexam.in',
    ccEmail: '',
    bccEmail: '',
    subject: 'टंकलेखन परीक्षा माहितीबाबत.',
    message:
      'महोदय,\nआपल्या संस्थेतर्फे आयोजित केलेल्या टंकलेखन परीक्षेची वेळ आणि केंद्राची माहिती मला प्राप्त झाली आहे. परीक्षेसाठी आवश्यक असलेले सर्व कागदपत्र मी सोबत जोडले आहेत. कृपया याची नोंद घ्यावी.',
    attachment: 'Imp Documents.doc',
    attachment2: ''
  },
  {
    language: 'mar',
    speed: 30,
    toEmail: 'principal@navjeevan.edu',
    ccEmail: '',
    bccEmail: '',
    subject: 'वार्षिक स्नेहसंमेलन निमंत्रण.',
    message:
      'आदरणीय सर,\nआमच्या महाविद्यालयाचे वार्षिक स्नेहसंमेलन येत्या शनिवारी सकाळी दहा वाजता आयोजित करण्यात आले आहे. तरी आपण या कार्यक्रमास प्रमुख पाहुणे म्हणून उपस्थित राहावे, ही नम्र विनंती.',
    attachment: 'Invitation Card.pdf',
    attachment2: ''
  },
  {
    language: 'mar',
    speed: 30,
    toEmail: 'sales@maharashtrabooks.in',
    ccEmail: '',
    bccEmail: '',
    subject: 'पुस्तकांच्या मागणीबाबत.',
    message:
      'महोदय,\nआमच्या वाचनालयासाठी मराठी आणि इंग्रजी टंकलेखनाची प्रत्येकी वीस पुस्तके पाठवावीत. पुस्तकांचे बिल आणि डिलिव्हरी तपशील लवकरात लवकर ईमेलने कळवावेत, ही विनंती.',
    attachment: 'Order List.xls',
    attachment2: ''
  },
  {
    language: 'mar',
    speed: 30,
    toEmail: 'accounts@samarthinst.in',
    ccEmail: '',
    bccEmail: '',
    subject: 'ऑनलाईन फी पावती पाठवण्याबाबत.',
    message:
      'महोदय,\nमी माझ्या चालू महिन्याच्या प्रशिक्षणाची संपूर्ण फी ऑनलाईन पद्धतीने भरलेली आहे. कृपया त्याची खात्री करून घ्यावी आणि संलग्न पावतीची नोंद आपल्या खात्यावर करावी.',
    attachment: 'Online Receipt.pdf',
    attachment2: ''
  },

  // ---- MARATHI 40 WPM (TO + CC + BCC + Subject + Message + 2 Attachments) ----
  {
    language: 'mar',
    speed: 40,
    toEmail: 'josefmumbai@typingexam.in',
    ccEmail: 'arunpaper@cc.in',
    bccEmail: 'dpali@itwizz.in',
    subject: 'ट्रॅक्टर व ट्रॉली सेवा देण्याबाबत.',
    message:
      'महोदय,\nया प्रतिष्ठापना केंद्रात २ ट्रॅक्टर व २ ट्रॉली आहेत. परंतू दोन्ही ट्रॉली ट्रॅक्टर दि. २५ मार्च २०१८ पासून सिंचन आडवे कालव्याचे कामाचे क्षेत्रफळात कामाची मोजदाद घेण्याकरता तैनात होत आहे. दोन्ही ट्रॅक्टर दुरुस्तीसाठी जवळपास मधेच दिसून असून दुरुस्त होऊन मिळाल्यास आम्ही वापरण्यास आहोत. तरी विनंती की, आपणाकडून दोन ट्रॅक्टर व दोन ट्रॉली उपलब्ध करून द्याव्यात व सहकार्य करावे.',
    attachment: 'Invitation Card.pdf',
    attachment2: 'Delivery.xls'
  },
  {
    language: 'mar',
    speed: 40,
    toEmail: 'manager@deccanit.in',
    ccEmail: 'billing@deccanit.in',
    bccEmail: 'office@typingexam.in',
    subject: 'कार्यालयीन संगणक साहित्याचा करारनामा पाठवण्याबाबत.',
    message:
      'महोदय,\nआमच्या नवीन प्रशिक्षण केंद्रासाठी वीस संगणक व प्रिंटर खरेदी करण्याबाबत आपणाशी झालेल्या चर्चेनुसार अंतिम करारनामा तयार करण्यात आला आहे. कृपया सर्व अटी व शर्ती काळजीपूर्वक वाचून स्वाक्षरी केलेली प्रत आम्हाला परत पाठवावी. काही बदल असल्यास त्वरित संपर्क साधावा.',
    attachment: 'Agreement.pdf',
    attachment2: 'Invoice.pdf'
  },
  {
    language: 'mar',
    speed: 40,
    toEmail: 'hr@nashikdigital.com',
    ccEmail: 'admin@nashikdigital.com',
    bccEmail: 'records@cityoffice.in',
    subject: 'लिपिक व टंकलेखक पदासाठी अर्ज.',
    message:
      'प्रति,\nमा. व्यवस्थापक महोदय, आपल्या वर्तमानपत्रातील जाहिरातीस अनुसरून मी मराठी व इंग्रजी टंकलेखक पदासाठी अर्ज करीत आहे. मला या क्षेत्रातील तीन वर्षांचा प्रत्यक्ष कामाचा अनुभव असून माझे प्रमाणपत्र व संपूर्ण माहिती सोबत जोडली आहे. कृपया मुलाखतीची संधी द्यावी.',
    attachment: 'E Certificate.doc',
    attachment2: 'Passport Photo.png'
  },
  {
    language: 'mar',
    speed: 40,
    toEmail: 'events@punetech.org',
    ccEmail: 'team@punetech.org',
    bccEmail: 'director@punetech.org',
    subject: 'मासिक बैठकीचा तपशील व अहवाल सादरीकरण.',
    message:
      'प्रिय सर्व,\nयेत्या शुक्रवारी दुपारी तीन वाजता संस्थेच्या मुख्य कार्यालयात मासिक आढावा बैठक घेण्याचे निश्चित झाले आहे. या बैठकीत मागील महिन्यातील कामगिरी आणि पुढील नियोजनावर चर्चा केली जाईल. सर्वांनी आपापला तपशील सोबत आणावा.',
    attachment: 'Meeting Details.xls',
    attachment2: 'Imp Documents.doc'
  },

  // ---- ENGLISH 30 WPM ----
  {
    language: 'eng',
    speed: 30,
    toEmail: 'sales@apexsystems.com',
    ccEmail: '',
    bccEmail: '',
    subject: 'Order for Office Computers',
    message:
      'Dear Sir,\nWe are pleased to place an order for ten desktop computers for our typing institute. Please send the quotation and delivery schedule at the earliest. We have attached the complete order list for your reference.',
    attachment: 'Order List.xls',
    attachment2: ''
  },
  {
    language: 'eng',
    speed: 30,
    toEmail: 'hr@brightfuture.edu',
    ccEmail: '',
    bccEmail: '',
    subject: 'Application for Computer Operator Post',
    message:
      'Respected Sir,\nWith reference to your recent advertisement, I would like to apply for the post of Computer Operator in your organization. I have completed GCC-TBC English and Marathi typing courses. Please find my application attached.',
    attachment: 'Application.doc',
    attachment2: ''
  },
  {
    language: 'eng',
    speed: 30,
    toEmail: 'info@metroprint.in',
    ccEmail: '',
    bccEmail: '',
    subject: 'Invitation for Annual Function',
    message:
      'Dear Sir,\nOur institute is celebrating its annual prize distribution function on Saturday at 10 AM. We cordially invite you to grace the occasion with your presence. The invitation card is attached with this email.',
    attachment: 'Invitation Card.pdf',
    attachment2: ''
  },
  {
    language: 'eng',
    speed: 30,
    toEmail: 'billing@globalnet.in',
    ccEmail: '',
    bccEmail: '',
    subject: 'Confirmation of Online Payment',
    message:
      'Dear Team,\nWe have completed the online payment against last month invoice number 408. Kindly verify the transaction and update our account status. The payment receipt is attached below.',
    attachment: 'Online Receipt.pdf',
    attachment2: ''
  },

  // ---- ENGLISH 40 WPM (TO + CC + BCC + Subject + Message + 2 Attachments) ----
  {
    language: 'eng',
    speed: 40,
    toEmail: 'director@technoserve.co.in',
    ccEmail: 'hr@technoserve.co.in',
    bccEmail: 'audit@technoserve.co.in',
    subject: 'Monthly Project Meeting Schedule and Details',
    message:
      'Dear Sir,\nThis is to inform you that our monthly review meeting has been scheduled for next Monday at 11:00 AM in the main conference hall. All department heads are requested to attend the meeting on time and present their progress reports. The detailed agenda and participant list are attached in the Excel sheet for your review.',
    attachment: 'Meeting Details.xls',
    attachment2: 'Imp Documents.doc'
  },
  {
    language: 'eng',
    speed: 40,
    toEmail: 'contracts@primebuild.in',
    ccEmail: 'legal@primebuild.in',
    bccEmail: 'accounts@primebuild.in',
    subject: 'Draft Service Agreement for Approval',
    message:
      'Respected Madam,\nAs discussed during our telephone conversation yesterday, please find attached the draft service agreement for computer maintenance and support services for the upcoming financial year. Kindly review all clauses carefully and share your feedback or signed copy before the end of this week.',
    attachment: 'Agreement.pdf',
    attachment2: 'Invoice.pdf'
  },
  {
    language: 'eng',
    speed: 40,
    toEmail: 'dispatch@fastlogistics.in',
    ccEmail: 'billing@fastlogistics.in',
    bccEmail: 'manager@typingexam.in',
    subject: 'Request for Invoice and Delivery Status',
    message:
      'Dear Manager,\nWe placed an order for printing papers and toner cartridges five days ago, and we are still awaiting delivery confirmation. Kindly let us know the expected dispatch date and share a copy of the final tax invoice so our accounts team can process the payment without delay.',
    attachment: 'Invoice.pdf',
    attachment2: 'Delivery.xls'
  }
];

function escapeHtmlBasic(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeEmailLine(str) {
  return String(str ?? '')
    .normalize('NFC')
    .replace(/\u0930\u094D\u200D/g, '\u0931\u094D')
    .replace(/\u200D/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeEmailBody(str) {
  return String(str ?? '')
    .normalize('NFC')
    .replace(/\u0930\u094D\u200D/g, '\u0931\u094D')
    .replace(/\u200D/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
}

/**
 * Returns true if the email question uses the 40 WPM extended layout (CC, BCC, 2 Attachments).
 */
export function isEmail40Format(question) {
  if (!question) return false;
  return (
    Number(question.speed) === 40 ||
    Boolean(String(question.ccEmail ?? question.cc_email ?? '').trim()) ||
    Boolean(String(question.bccEmail ?? question.bcc_email ?? '').trim()) ||
    Boolean(String(question.attachment2 ?? question.attachment_2 ?? '').trim())
  );
}

/**
 * Generates video-style inline diff HTML (red = expected/missing/wrong, green = typed/extra).
 */
function buildDiffHtml(expected, actual) {
  const ops = diffWordsWithSpace(expected, actual);
  let html = '';
  let mistakes = 0;

  let i = 0;
  while (i < ops.length) {
    const cur = ops[i];
    if (cur.removed) {
      const next = ops[i + 1];
      if (next && next.added) {
        const expWords = (cur.value.match(/\S+/g) || []).length;
        const actWords = (next.value.match(/\S+/g) || []).length;
        mistakes += Math.max(expWords, actWords, 1);
        html += `<span class="em-diff-del">${escapeHtmlBasic(cur.value)}</span><span class="em-diff-ins">${escapeHtmlBasic(next.value)}</span>`;
        i += 2;
        continue;
      }
      const remWords = (cur.value.match(/\S+/g) || []).length;
      if (remWords > 0) mistakes += remWords;
      html += `<span class="em-diff-del">${escapeHtmlBasic(cur.value)}</span>`;
      i++;
      continue;
    }
    if (cur.added) {
      const addWords = (cur.value.match(/\S+/g) || []).length;
      if (addWords > 0) mistakes += addWords;
      html += `<span class="em-diff-ins">${escapeHtmlBasic(cur.value)}</span>`;
      i++;
      continue;
    }
    html += escapeHtmlBasic(cur.value);
    i++;
  }

  return { html, mistakes };
}

function formatAttachmentDiff(expected, actual) {
  const ok = expected === '' ? actual === '' : actual === expected;
  const html = ok
    ? escapeHtmlBasic(actual || 'None')
    : `<span class="em-diff-del">${escapeHtmlBasic(expected || 'None')}</span>${actual ? ` <span class="em-diff-ins">${escapeHtmlBasic(actual)}</span>` : ' <span class="em-diff-ins">(No file attached)</span>'}`;
  return { ok, html };
}

/**
 * Exact GCC-TBC Video Marking Scheme (Total = 5 Marks):
 *
 * 30 WPM Mode (TO, Subject, Message, 1 Attachment, SEND):
 * - TO:         1.0 mark (exact match; 1 char mistake = 0)
 * - Subject:    1.0 mark (exact match; 1 char/word mistake = 0)
 * - Message:    1.0 mark (-0.5 mark per word mistake; min 0)
 * - Attachment: 1.0 mark (exact filename match)
 * - SEND:       1.0 mark (awarded when user clicks SEND -> OK)
 *   Total = 5.0 marks | Pass >= 2.5
 *
 * 40 WPM Mode (TO, CC, BCC, Subject, Message, 2 Attachments, SEND):
 * - TO:           0.5 mark (exact match)
 * - CC:           0.5 mark (exact match)
 * - BCC:          0.5 mark (exact match)
 * - Subject:      0.5 mark (exact match)
 * - Message:      1.0 mark (-0.5 mark per word mistake; min 0)
 * - Attachment 1: 0.5 mark (exact filename match)
 * - Attachment 2: 0.5 mark (exact filename match)
 * - SEND:         1.0 mark (awarded when user clicks SEND -> OK)
 *   Total = 5.0 marks | Pass >= 2.5
 */
export function evaluateEmail(question, answer, options = {}) {
  const extended = isEmail40Format(question);
  const sendConfirmed = options.sendConfirmed !== false;

  const qTo = normalizeEmailLine(question?.toEmail ?? question?.to_email ?? '');
  const aTo = normalizeEmailLine(answer?.toEmail ?? answer?.to ?? '');
  const qCc = normalizeEmailLine(question?.ccEmail ?? question?.cc_email ?? '');
  const aCc = normalizeEmailLine(answer?.ccEmail ?? answer?.cc ?? '');
  const qBcc = normalizeEmailLine(question?.bccEmail ?? question?.bcc_email ?? '');
  const aBcc = normalizeEmailLine(answer?.bccEmail ?? answer?.bcc ?? '');
  const qSub = normalizeEmailLine(question?.subject ?? '');
  const aSub = normalizeEmailLine(answer?.subject ?? '');
  const qMsg = normalizeEmailBody(question?.message ?? '');
  const aMsg = normalizeEmailBody(answer?.message ?? '');
  const qAtt1 = String(question?.attachment ?? '').trim();
  const aAtt1 = String(answer?.attachment ?? '').trim();
  const qAtt2 = String(question?.attachment2 ?? question?.attachment_2 ?? '').trim();
  const aAtt2 = String(answer?.attachment2 ?? answer?.attachment_2 ?? '').trim();

  const toCorrect = qTo !== '' && aTo.toLowerCase() === qTo.toLowerCase();
  const ccCorrect = extended ? (qCc === '' ? aCc === '' : aCc.toLowerCase() === qCc.toLowerCase()) : true;
  const bccCorrect = extended ? (qBcc === '' ? aBcc === '' : aBcc.toLowerCase() === qBcc.toLowerCase()) : true;
  const subjectCorrect = qSub !== '' && aSub === qSub;
  const att1Diff = formatAttachmentDiff(qAtt1, aAtt1);
  const att2Diff = extended ? formatAttachmentDiff(qAtt2, aAtt2) : { ok: true, html: '' };

  const msgDiff = buildDiffHtml(qMsg, aMsg);
  const messageMistakes = msgDiff.mistakes;
  const messageMarks = Math.max(0, Number((1 - messageMistakes * 0.5).toFixed(1)));
  const sendMarks = sendConfirmed ? 1 : 0;

  const toDiff = toCorrect
    ? { html: escapeHtmlBasic(aTo), mistakes: 0 }
    : buildDiffHtml(qTo, aTo || '(empty)');
  const ccDiff = ccCorrect
    ? { html: escapeHtmlBasic(aCc || (extended ? '(none)' : '')), mistakes: 0 }
    : buildDiffHtml(qCc, aCc || '(empty)');
  const bccDiff = bccCorrect
    ? { html: escapeHtmlBasic(aBcc || (extended ? '(none)' : '')), mistakes: 0 }
    : buildDiffHtml(qBcc, aBcc || '(empty)');
  const subDiff = subjectCorrect
    ? { html: escapeHtmlBasic(aSub), mistakes: 0 }
    : buildDiffHtml(qSub, aSub || '(empty)');

  let toMarks, ccMarks, bccMarks, subjectMarks, att1Marks, att2Marks;
  let breakdown;

  if (extended) {
    toMarks = toCorrect ? 0.5 : 0;
    ccMarks = ccCorrect ? 0.5 : 0;
    bccMarks = bccCorrect ? 0.5 : 0;
    subjectMarks = subjectCorrect ? 0.5 : 0;
    att1Marks = att1Diff.ok ? 0.5 : 0;
    att2Marks = att2Diff.ok ? 0.5 : 0;

    breakdown = {
      to: { marks: toMarks, max: 0.5, correct: toCorrect, diffHtml: toDiff.html },
      cc: { marks: ccMarks, max: 0.5, correct: ccCorrect, diffHtml: ccDiff.html },
      bcc: { marks: bccMarks, max: 0.5, correct: bccCorrect, diffHtml: bccDiff.html },
      subject: { marks: subjectMarks, max: 0.5, correct: subjectCorrect, diffHtml: subDiff.html },
      message: { marks: messageMarks, max: 1, mistakes: messageMistakes, diffHtml: msgDiff.html },
      attachment: { marks: att1Marks, max: 0.5, correct: att1Diff.ok, diffHtml: att1Diff.html },
      attachment2: { marks: att2Marks, max: 0.5, correct: att2Diff.ok, diffHtml: att2Diff.html },
      send: { marks: sendMarks, max: 1, correct: sendConfirmed }
    };
  } else {
    toMarks = toCorrect ? 1 : 0;
    ccMarks = 0;
    bccMarks = 0;
    subjectMarks = subjectCorrect ? 1 : 0;
    att1Marks = att1Diff.ok ? 1 : 0;
    att2Marks = 0;

    breakdown = {
      to: { marks: toMarks, max: 1, correct: toCorrect, diffHtml: toDiff.html },
      subject: { marks: subjectMarks, max: 1, correct: subjectCorrect, diffHtml: subDiff.html },
      message: { marks: messageMarks, max: 1, mistakes: messageMistakes, diffHtml: msgDiff.html },
      attachment: { marks: att1Marks, max: 1, correct: att1Diff.ok, diffHtml: att1Diff.html },
      send: { marks: sendMarks, max: 1, correct: sendConfirmed }
    };
  }

  const totalObtained = Number(
    (toMarks + ccMarks + bccMarks + subjectMarks + messageMarks + att1Marks + att2Marks + sendMarks).toFixed(1)
  );
  const totalMistakes =
    (toCorrect ? 0 : 1) +
    (extended && !ccCorrect ? 1 : 0) +
    (extended && !bccCorrect ? 1 : 0) +
    (subjectCorrect ? 0 : 1) +
    messageMistakes +
    (att1Diff.ok ? 0 : 1) +
    (extended && !att2Diff.ok ? 1 : 0) +
    (sendConfirmed ? 0 : 1);
  const passed = totalObtained >= EMAIL_PASS_MARKS;

  return {
    mode: extended ? '40' : '30',
    extended,
    totalMarks: EMAIL_TOTAL_MARKS,
    marks: totalObtained,
    mistakes: totalMistakes,
    passed,
    resultLabel: passed ? 'PASS' : 'FAIL',
    breakdown
  };
}
