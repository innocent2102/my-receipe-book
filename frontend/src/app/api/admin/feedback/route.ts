import { forwardAdminGet } from '@/lib/emailProxy';

/** GET lists every user's feedback with a rating summary (admins only, 403 otherwise). */
export async function GET() {
  return forwardAdminGet('/feedback');
}
