/**
 * Real Email OTP sender supporting Resend API and EmailJS REST API.
 * Strictly requires valid provider credentials (no fake/local OTP fallback).
 */

export function getEmailConfig(db) {
  const rows = db
    .prepare(
      `SELECT key, value FROM settings WHERE key IN (
        'email_provider', 'emailjs_service_id', 'emailjs_template_id', 'emailjs_public_key',
        'resend_api_key', 'resend_from'
      )`
    )
    .all();

  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const resendApiKey = process.env.RESEND_API_KEY || map.resend_api_key || '';
  const resendFrom = process.env.RESEND_FROM || map.resend_from || 'GCC-TBC Typing <onboarding@resend.dev>';
  const emailjsServiceId = process.env.EMAILJS_SERVICE_ID || map.emailjs_service_id || '';
  const emailjsTemplateId = process.env.EMAILJS_TEMPLATE_ID || map.emailjs_template_id || '';
  const emailjsPublicKey = process.env.EMAILJS_PUBLIC_KEY || map.emailjs_public_key || '';

  let provider = map.email_provider || 'emailjs';
  if (provider === 'resend' && !resendApiKey && emailjsServiceId) provider = 'emailjs';
  if (provider === 'emailjs' && !emailjsServiceId && resendApiKey) provider = 'resend';

  const configured =
    provider === 'resend'
      ? Boolean(resendApiKey)
      : Boolean(emailjsServiceId && emailjsTemplateId && emailjsPublicKey);

  return {
    provider,
    configured,
    resendApiKey,
    resendFrom,
    emailjsServiceId,
    emailjsTemplateId,
    emailjsPublicKey
  };
}

export async function sendVerificationOtpEmail(db, { toEmail, otp, purpose = 'Admin User ID / Password Change' }) {
  const cfg = getEmailConfig(db);
  if (!cfg.configured) {
    throw Object.assign(
      new Error(
        'Email service is not configured. Configure EmailJS or Resend API keys in Admin Account Settings first.'
      ),
      { status: 400 }
    );
  }

  if (cfg.provider === 'resend') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.resendApiKey}`
      },
      body: JSON.stringify({
        from: cfg.resendFrom,
        to: [toEmail],
        subject: 'Admin OTP Verification — GCC-TBC Typing Portal (SURAJ PRAJAPATI)',
        text: `Your OTP for ${purpose} is: ${otp}\n\nThis OTP is valid for 10 minutes. Do not share it with anyone.`
      })
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => res.statusText);
      throw Object.assign(new Error(`Resend email failed: ${msg}`), { status: 502 });
    }
    return { provider: 'resend' };
  }

  const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      service_id: cfg.emailjsServiceId,
      template_id: cfg.emailjsTemplateId,
      user_id: cfg.emailjsPublicKey,
      template_params: {
        to_email: toEmail,
        email: toEmail,
        otp,
        passcode: otp,
        purpose,
        admin_name: 'SURAJ PRAJAPATI',
        app_name: 'GCC-TBC Typing Practice Portal'
      }
    })
  });

  if (!res.ok) {
    const msg = await res.text().catch(() => res.statusText);
    throw Object.assign(new Error(`EmailJS send failed: ${msg}`), { status: 502 });
  }
  return { provider: 'emailjs' };
}
