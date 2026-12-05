export function emailLayout({ subject, paragraph, url, buttonText, expiryText }) {
  return {
    subject,
    html: `<div style="max-width:560px;margin:auto;font-family:system-ui,-apple-system,sans-serif;color:#111827">
      <h1 style="font-size:22px;margin:24px 0 16px">MediFlow</h1>
      <p style="line-height:1.5;margin:0 0 16px">${paragraph}</p>
      <p style="margin:24px 0">
        <a href="${url}" style="display:inline-block;background:#2563EB;color:#FFFFFF;padding:12px 18px;text-decoration:none;border-radius:6px">${buttonText}</a>
      </p>
      <p style="line-height:1.5;margin:16px 0">${expiryText}</p>
      <p style="word-break:break-all;color:#4B5563;font-size:13px;margin:16px 0 24px">${url}</p>
    </div>`
  };
}
