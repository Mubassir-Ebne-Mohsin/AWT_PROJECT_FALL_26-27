import { adoptSession, api, updateSessionUser, type AuthSession, type User } from "@/lib/api/client";
import { clearSessionHint } from "@/lib/session-hint";
import type { components } from "@/lib/api/phase3-schema";

type S = components["schemas"];
export type AccountExport = S["AccountExport"];

// Account failures stay on the Settings screen: a local scope never opens a global system screen.
const local = { scope: "local" } as const;

export async function changeUsername(username: string): Promise<User> {
  const user = await api<User>("/account/profile", { ...local, method: "PATCH", body: { username } });
  updateSessionUser(user);
  return user;
}

export async function changeDisplayName(displayName: string): Promise<User> {
  const user = await api<User>("/account/profile", { ...local, method: "PATCH", body: { displayName } });
  updateSessionUser(user);
  return user;
}

/** The server ends every other session and answers with a fresh one for this device; adopt it so nothing here breaks. */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const session = await api<AuthSession>("/auth/password", { ...local, method: "POST", body: { currentPassword, newPassword } });
  adoptSession(session);
}

export const exportAccount = () => api<AccountExport>("/account/export", local);

/**
 * Deletes the account; on success the "someone is signed in" marker is cleared. The in-memory session is left for the
 * caller's full page load to discard: telling the app it is signed out would send the person to the login screen.
 */
export async function deleteAccount(password: string, confirmation: string): Promise<void> {
  await api<void>("/account/delete", { ...local, method: "POST", body: { password, confirmation } });
  clearSessionHint();
}

export const PAT_SCOPES = [
  "designs:read",
  "designs:write",
  "simulation:run",
  "region-lab:read",
  "region-lab:write",
] as const;

export type PatScope = (typeof PAT_SCOPES)[number];

export interface PersonalAccessTokenItem {
  id: string;
  name: string;
  prefix: string;
  scopes: PatScope[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedPersonalAccessToken extends PersonalAccessTokenItem {
  token: string;
}

export const listPersonalAccessTokens = () =>
  api<PersonalAccessTokenItem[]>("/auth/tokens", local);

export const createPersonalAccessToken = (input: {
  name: string;
  scopes: PatScope[];
  expiresInDays?: number | null;
}) =>
  api<CreatedPersonalAccessToken>("/auth/tokens", {
    ...local,
    method: "POST",
    body: input,
  });

export const revokePersonalAccessToken = (id: string) =>
  api<{ revoked: true; id: string }>(`/auth/tokens/${id}`, {
    ...local,
    method: "DELETE",
  });
