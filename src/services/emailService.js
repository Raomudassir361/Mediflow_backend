import { env } from "../config/env.js";
import { createMailer } from "../config/mailer.js";
import { logger } from "../utils/logger.js";
import { verificationTemplate } from "../emails/verification.js";
import { resetPasswordTemplate } from "../emails/resetPassword.js";
import { invitationTemplate } from "../emails/invitation.js";
import { ApiError } from "../utils/ApiError.js";

const mailer = createMailer();

export async function sendEmail(to, subject, html) {
  if (!mailer) {
    logger.warn("SMTP is not configured; email was not sent", { to, subject });
    return;
  }
  try {
    await mailer.sendMail({ from: env.EMAIL_FROM, to, subject, html });
  } catch (error) {
    console.error("SMTP ERROR:", error);
    logger.error("SMTP delivery failed", {
      to,
      subject,
      code: error?.code,
      responseCode: error?.responseCode,
      response: error?.response,
      command: error?.command,
      message: error?.message
    });
    throw new ApiError(502, "Email delivery failed; verify SMTP settings and credentials");
  }
}

export async function sendVerificationEmail(email, token) {
  const url = `${env.WEBSITE_URL}/verify-email?token=${encodeURIComponent(token)}`;
  const template = verificationTemplate(url);
  await sendEmail(email, template.subject, template.html);
}

export async function sendResetEmail(email, token) {
  const url = `${env.WEBSITE_URL}/reset-password?token=${encodeURIComponent(token)}`;
  const template = resetPasswordTemplate(url);
  await sendEmail(email, template.subject, template.html);
}

export async function sendInvitationEmail(email, token) {
  const url = `${env.DASHBOARD_URL}/accept-invite?token=${encodeURIComponent(token)}`;
  const template = invitationTemplate(url);
  await sendEmail(email, template.subject, template.html);
}
