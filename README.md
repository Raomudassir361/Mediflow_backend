# MediFlow Backend

## Deployment

- Use HTTPS for the API and both frontends.
- Set `WEBSITE_URL` and `DASHBOARD_URL` to exact HTTPS origins, with no trailing slash.
- Set `COOKIE_SAMESITE=lax` when the origins share a site; use `none` for cross-site HTTPS clients.
- Set a strong `JWT_ACCESS_SECRET` of at least 48 characters.
- Configure MongoDB Atlas as a replica set and allow transaction support.
- Set `NODE_ENV=production`, `PORT` and `MONGODB_URI`.
- Configure SMTP and Cloudinary credentials through environment variables only.
- If online payments are enabled, set `PAYMENT_WEBHOOK_SECRET` and configure the provider webhook signature.
- Allow the application host through MongoDB Atlas network access.
- Run `npm run create-admin` once, then remove `ADMIN_PASSWORD` from the environment.
