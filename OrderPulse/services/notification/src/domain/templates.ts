function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

// Go: notification/kafka_consumer.go:67-89 | Inventory: F46
export function buildOtpEmail(input: {
  name: string;
  otp: string;
  expiresInSeconds: number;
}): RenderedEmail {
  const safeName = escapeHtml(input.name);
  const safeOtp = escapeHtml(input.otp);

  return {
    subject: 'Your OrderPulse Verification Code',
    text: `Hello ${input.name},\n\nYour OrderPulse verification code is: ${input.otp}\nThis code will expire in ${input.expiresInSeconds} seconds.\n\nIf you did not request this code, please ignore this email.`,
    html: `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #fafaf8; padding: 30px; margin: 0;">
  <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e7e5e4; padding: 32px; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 24px;">
      <span style="background: #0f4a36; color: #ffffff; font-weight: 800; padding: 6px 10px; border-radius: 6px; font-size: 14px;">OP</span>
      <span style="font-size: 18px; font-weight: 700; color: #1c1917; letter-spacing: -0.5px;">OrderPulse</span>
    </div>
    <h2 style="font-size: 20px; font-weight: 700; color: #1c1917; margin-top: 0;">Confirm Your Email</h2>
    <p style="font-size: 14px; color: #57534e; line-height: 1.5;">Hello <strong>${safeName}</strong>,<br>Use the verification code below to complete your registration on the OrderPulse platform.</p>
    <div style="background: #f5f5f4; border-radius: 8px; padding: 16px; text-align: center; margin: 24px 0;">
      <span style="font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #0f4a36; font-family: monospace;">${safeOtp}</span>
    </div>
    <p style="font-size: 12px; color: #78716c; line-height: 1.4;">This code is valid for <strong>${input.expiresInSeconds} seconds (5 minutes)</strong>. Do not share this code with anyone.</p>
    <hr style="border: none; border-top: 1px solid #e7e5e4; margin: 24px 0;">
    <p style="font-size: 11px; color: #a8a29e; text-align: center;">© OrderPulse Commerce. Distributed Order & Fulfillment Platform.</p>
  </div>
</body>
</html>`,
  };
}

// Go: notification/kafka_consumer.go:113-132 | Inventory: F46
export function buildWelcomeEmail(input: { name: string; frontendUrl: string }): RenderedEmail {
  const baseUrl = input.frontendUrl.replace(/\/+$/, '');
  const safeName = escapeHtml(input.name);
  const safeProductsUrl = escapeHtml(`${baseUrl}/products`);

  return {
    subject: 'Welcome to OrderPulse!',
    text: `Welcome to OrderPulse, ${input.name}!\n\nYour account has been registered and verified.\nExplore our curated provisions and real-time order tracking: ${baseUrl}`,
    html: `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #fafaf8; padding: 30px; margin: 0;">
  <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e7e5e4; padding: 32px; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 24px;">
      <span style="background: #0f4a36; color: #ffffff; font-weight: 800; padding: 6px 10px; border-radius: 6px; font-size: 14px;">OP</span>
      <span style="font-size: 18px; font-weight: 700; color: #1c1917; letter-spacing: -0.5px;">OrderPulse</span>
    </div>
    <h2 style="font-size: 20px; font-weight: 700; color: #1c1917; margin-top: 0;">Welcome to OrderPulse, ${safeName}!</h2>
    <p style="font-size: 14px; color: #57534e; line-height: 1.5;">Your account is active. You can now explore handcrafted culinary provisions, build your real-time cart, and track orders directly from kitchen to table.</p>
    <div style="text-align: center; margin: 28px 0;">
      <a href="${safeProductsUrl}" style="background: #0f4a36; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 14px; font-weight: 600; display: inline-block;">Browse Menu Catalog</a>
    </div>
    <hr style="border: none; border-top: 1px solid #e7e5e4; margin: 24px 0;">
    <p style="font-size: 11px; color: #a8a29e; text-align: center;">© OrderPulse Commerce. Distributed Order & Fulfillment Platform.</p>
  </div>
</body>
</html>`,
  };
}
