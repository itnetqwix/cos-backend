export function renderPotcastsInvitationEmail(input: {
  name?: string;
  title: string;
  role: 'Host' | 'Guest';
  scheduledAt: Date | null;
  joinUrl: string;
}): { subject: string; html: string; text: string } {
  const when = input.scheduledAt
    ? `${input.scheduledAt.toISOString()} UTC`
    : 'the scheduled time on the invitation';
  const subject = `POTCasts invitation: ${input.title}`;
  const greeting = input.name ? `Hello ${escapeHtml(input.name)},` : 'Hello,';
  const text = [
    greeting,
    '',
    `You are invited to "${input.title}" as the ${input.role}.`,
    `Scheduled time: ${when}.`,
    'Further participation instructions have not been specified.',
    'Open this secure link to respond:',
    input.joinUrl,
  ].join('\n');
  const html = `<p>${greeting}</p><p>You are invited to "${escapeHtml(input.title)}" as the ${input.role}.</p><p>Scheduled time: ${escapeHtml(when)}.</p><p>Further participation instructions have not been specified.</p><p><a href="${escapeHtml(input.joinUrl)}">Open the secure invitation</a></p>`;
  return { subject, html, text };
}

export function renderPotcastsJoinReadyEmail(input: {
  name?: string;
  title: string;
  role: 'Host' | 'Guest';
  dashboardUrl: string;
}): { subject: string; html: string; text: string } {
  const subject = `POTCasts is ready to join: ${input.title}`;
  const greeting = input.name ? `Hello ${escapeHtml(input.name)},` : 'Hello,';
  const text = [
    greeting,
    '',
    `"${input.title}" is ready to join.`,
    `Open your ${input.role} dashboard:`,
    input.dashboardUrl,
  ].join('\n');
  const html = `<p>${greeting}</p><p>"${escapeHtml(input.title)}" is ready to join.</p><p><a href="${escapeHtml(input.dashboardUrl)}">Open your ${input.role} dashboard</a></p>`;
  return { subject, html, text };
}

export interface ResetEmailTemplateProps {
  name?: string;
  resetUrl: string;
  expiresInMinutes?: number;
  appName?: string;
}

export function renderPasswordResetEmail({
  name,
  resetUrl,
  expiresInMinutes = 60,
  appName = 'Ripskis Contest OS',
}: ResetEmailTemplateProps): { subject: string; html: string; text: string } {
  const subject = `Reset your password - ${appName}`;
  const greeting = name ? `Hello ${name},` : 'Hello,';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b0f12; color: #e2e8f0; margin: 0; padding: 24px; }
    .card { max-width: 540px; margin: 0 auto; background-color: #12181f; border: 1px solid #1e293b; border-radius: 16px; padding: 32px; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5); }
    .logo { font-size: 20px; font-weight: 900; letter-spacing: -0.025em; color: #22c55e; margin-bottom: 24px; text-transform: uppercase; }
    h1 { font-size: 22px; font-weight: 800; color: #f8fafc; margin-top: 0; margin-bottom: 12px; }
    p { font-size: 14px; line-height: 1.6; color: #94a3b8; margin: 0 0 16px 0; }
    .btn-container { margin: 28px 0; text-align: center; }
    .btn { display: inline-block; background-color: #16a34a; color: #ffffff !important; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 28px; border-radius: 9999px; box-shadow: 0 4px 14px 0 rgba(22, 163, 74, 0.39); }
    .note { font-size: 12px; color: #64748b; border-top: 1px solid #1e293b; padding-top: 20px; margin-top: 24px; }
    .link-box { word-break: break-all; font-family: monospace; font-size: 11px; color: #22c55e; background-color: #0f172a; padding: 12px; border-radius: 8px; border: 1px solid #1e293b; margin-top: 8px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">${appName}</div>
    <h1>Password Reset Request</h1>
    <p>${greeting}</p>
    <p>We received a request to reset your password for your account on ${appName}. Click the button below to choose a new password:</p>
    
    <div class="btn-container">
      <a href="${resetUrl}" class="btn" target="_blank" rel="noopener noreferrer">Reset Your Password</a>
    </div>

    <p>This password reset link is valid for <strong>${expiresInMinutes} minutes</strong> and can only be used once.</p>
    
    <p class="note">If you did not request this password reset, please ignore this email or reach out to security support. Your password will remain unchanged.</p>
    
    <p class="note" style="margin-top: 12px; border-top: none; padding-top: 0;">
      If the button above does not work, copy and paste this URL into your browser:
      <div class="link-box">${resetUrl}</div>
    </p>
  </div>
</body>
</html>`;

  const text = `${appName} - Password Reset Request

${greeting}

We received a request to reset your password for your account on ${appName}.

To reset your password, visit the following link:
${resetUrl}

This link is valid for ${expiresInMinutes} minutes and can only be used once.

If you did not request this password reset, please ignore this email. Your password will remain unchanged.
`;

  return { subject, html, text };
}

export function renderVerificationEmail({
  name,
  verifyUrl,
  expiresInMinutes = 60,
  appName = 'Ripskis Contest OS',
}: {
  name?: string;
  verifyUrl: string;
  expiresInMinutes?: number;
  appName?: string;
}): { subject: string; html: string; text: string } {
  const subject = `Verify your email - ${appName}`;
  const greeting = name ? `Hello ${name},` : 'Hello,';
  const html = `<!DOCTYPE html>
<html lang="en"><body style="font-family:sans-serif;background:#0b0f12;color:#e2e8f0;padding:24px">
<div style="max-width:540px;margin:0 auto;background:#12181f;border:1px solid #1e293b;border-radius:16px;padding:32px">
<p style="color:#22c55e;font-weight:900">${appName}</p>
<h1 style="color:#f8fafc">Verify your email</h1>
<p>${greeting}</p>
<p>Confirm this address to finish creating your Ripskis account.</p>
<p style="text-align:center;margin:28px 0"><a href="${verifyUrl}" style="background:#16a34a;color:#fff;text-decoration:none;font-weight:700;padding:12px 28px;border-radius:9999px">Verify email</a></p>
<p>This link is valid for ${expiresInMinutes} minutes and can only be used once.</p>
<p style="font-size:12px;color:#64748b">If you did not sign up, you can ignore this email.</p>
<p style="word-break:break-all;font-size:11px;color:#22c55e">${verifyUrl}</p>
</div></body></html>`;
  const text = `${greeting}

Confirm your email to finish creating your Ripskis account:
${verifyUrl}

This link is valid for ${expiresInMinutes} minutes and can only be used once.
`;
  return { subject, html, text };
}

export function renderZooteerInvitationEmail(input: {
  name?: string;
  roomName: string;
  inviteUrl: string;
  expiresAt: Date;
}): { subject: string; html: string; text: string } {
  const subject = `You're invited to ${input.roomName} on Ripskis`;
  const greeting = input.name ? `Hello ${input.name},` : 'Hello,';
  const expires = input.expiresAt.toISOString();
  const text = `${greeting}

You have been invited to ${input.roomName} on Ripskis.
Open this link while signed in as the invited account:
${input.inviteUrl}

The invitation expires at ${expires}. It works only for the account it was sent to.
`;
  const html = `<p>${greeting}</p><p>You have been invited to ${escapeHtml(input.roomName)} on Ripskis.</p><p><a href="${escapeHtml(input.inviteUrl)}">Open the invitation</a></p><p>Expires at ${expires}. This link works only for the invited account.</p>`;
  return { subject, html, text };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
