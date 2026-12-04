import { forwardAdminGet } from '@/lib/emailProxy';

/** GET returns `{ isAdmin }` for the current user. */
export async function GET() {
  return forwardAdminGet('/me');
}
