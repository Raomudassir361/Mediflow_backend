import { emailLayout } from "./layout.js";

export function invitationTemplate(url) {
  return emailLayout({
    subject: "Accept your MediFlow invitation",
    paragraph: "Set your password to activate your account.",
    url,
    buttonText: "Accept invitation",
    expiryText: "This link expires in 48 hours."
  });
}
