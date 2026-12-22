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
- Run `npm run seed:products` to upsert the mock product catalog by name and category without clearing existing records or stock.

## Admin catalog

- `DELETE /api/v1/admin/medicines/:id` archives a product without deleting its stock or transaction history.
- `PATCH /api/v1/admin/medicines/:id/restore` restores it to the current catalog; `GET /api/v1/admin/medicines?archived=true` lists archived products.
- Category responses include `productCount`. Deleting a category archives it; archived categories remain linked to existing products and can be restored with `PATCH /api/v1/admin/categories/:id/restore`.
- Category lists exclude archived categories by default; use `?archived=true` to list archived categories or `?includeArchived=true` to include both.
# Mediflow_backend
