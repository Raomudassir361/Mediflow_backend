import * as authService from "../services/authService.js";
import { refreshCookieName, refreshCookieOptions } from "../utils/cookies.js";
import { uploadImage } from "../services/uploadService.js";

export async function register(req, res) {
  const data = await authService.register(req.body);
  res.status(201).json({ data });
}

export async function login(req, res) {
  const result = await authService.login(req.body, req.client, req);
  res.cookie(refreshCookieName(req.client), result.refreshToken, {
    ...refreshCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
  res.json({ data: { accessToken: result.accessToken, user: result.user } });
}

export async function refresh(req, res) {
  const name = refreshCookieName(req.client);
  const result = await authService.refresh(req.cookies[name], req.client, req);
  res.cookie(name, result.refreshToken, {
    ...refreshCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
  res.json({ data: { accessToken: result.accessToken } });
}

export async function logout(req, res) {
  const name = refreshCookieName(req.client);
  await authService.logout(req.cookies[name], req.client);
  res.clearCookie(name, refreshCookieOptions());
  res.json({ data: { loggedOut: true } });
}

export async function me(req, res) {
  res.json({ data: await authService.getMe(req.user.id) });
}

export async function updateMe(req, res) {
  res.json({ data: await authService.updateMe(req.user.id, req.body) });
}

export async function uploadAvatar(req, res) {
  const uploaded = await uploadImage(req.file);
  res.json({ data: await authService.updateAvatar(req.user.id, uploaded) });
}

export async function sessions(req, res) {
  const name = refreshCookieName(req.client);
  const data = await authService.listSessions(req.user.id, req.client, req.cookies[name]);
  res.json({ data });
}

export async function revokeSession(req, res) {
  const name = refreshCookieName(req.client);
  const result = await authService.revokeSession(req.user.id, req.client, req.cookies[name], req.params.id);
  if (result.current) res.clearCookie(name, refreshCookieOptions());
  res.json({ data: result });
}

export async function logoutAll(req, res) {
  await authService.logoutAll(req.user.id);
  res.clearCookie(refreshCookieName(req.client), refreshCookieOptions());
  res.json({ data: { loggedOut: true } });
}

export async function changePassword(req, res) {
  await authService.changePassword(req.user.id, req.body.oldPassword, req.body.newPassword);
  res.json({ data: { passwordChanged: true } });
}

export async function forgotPassword(req, res) {
  await authService.forgotPassword(req.body.email);
  res.json({ data: { message: "If the account exists, a reset link will be sent" } });
}

export async function resetPassword(req, res) {
  await authService.resetPassword(req.body.token, req.body.password);
  res.json({ data: { passwordReset: true } });
}

export async function verifyEmail(req, res) {
  await authService.verifyEmail(req.body.token);
  res.json({ data: { emailVerified: true } });
}

export async function resendVerification(req, res) {
  await authService.resendVerification(req.user.id);
  res.json({ data: { verificationSent: true } });
}

export async function acceptInvite(req, res) {
  await authService.acceptInvitation(req.body.token, req.body.password);
  res.json({ data: { invitationAccepted: true } });
}
