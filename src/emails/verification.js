import { emailLayout } from "./layout.js";

export function verificationTemplate(url) {
  return emailLayout({
    subject: "Verify your MediFlow email",
    paragraph: "Verify your email address to place orders.",
    url,
    buttonText: "Verify email",
    expiryText: "This link expires in 24 hours."
  });
}
