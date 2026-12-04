import type { NextRequest } from 'next/server';
import { forwardPostWithEmail } from '@/lib/emailProxy';

/** POST reports an import that went wrong: `{ method, sourceUrl?, aiUsed?, errorCode?, comment?, draft? }`. */
export async function POST(req: NextRequest) {
  return forwardPostWithEmail(req, '/api/import-reports');
}
