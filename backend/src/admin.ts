/**
 * Admins are configured with `ADMIN_EMAILS` - a comma, semicolon or whitespace separated list
 * of e-mail addresses. It lives only in the backend environment, so the list never reaches
 * the browser; the UI only learns whether the current user is an admin.
 */
export function adminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS ?? '';
  return new Set(
    raw
      .split(/[\s,;]+/)
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isAdminEmail(email: string | null | undefined): boolean {
  const normalized = email?.trim().toLowerCase();
  if (!normalized) return false;
  return adminEmails().has(normalized);
}
