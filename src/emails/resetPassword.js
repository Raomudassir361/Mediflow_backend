import { emailLayout } from "./layout.js";

export function resetPasswordTemplate(url) {
  return emailLayout({
    subject: "Reset your MediFlow password",
    paragraph: "Use this link to choose a new password.",
    url,
    buttonText: "Reset password",
    expiryText: "This link expires in 1 hour."
  });
}
