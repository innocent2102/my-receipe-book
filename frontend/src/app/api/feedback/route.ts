import type { NextRequest } from 'next/server';
import { forwardPostWithEmail } from '@/lib/emailProxy';

/** POST sends feedback about the app: `{ rating, comment?, page?, userAgent? }`. */
export async function POST(req: NextRequest) {
  return forwardPostWithEmail(req, '/api/feedback');
}