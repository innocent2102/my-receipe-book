import { forwardAdminGet } from '@/lib/emailProxy';

/** GET lists every user's import reports with the imported recipe (admins only, 403 otherwise). */
export async function GET() {
  return forwardAdminGet('/import-reports');
}
