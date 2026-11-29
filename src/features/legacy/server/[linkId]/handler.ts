import { legacyFeatureDisabled } from '@/features/legacy/lib/legacy-features';
import { canViewLink } from '@/features/legacy/lib/permissions';
import { parseRequest } from '@/lib/request';
import { json, unauthorized } from '@/lib/response';
import { getLink } from '@/queries/prisma/link';

export async function GET(request: Request, { params }: { params: Promise<{ linkId: string }> }) {
  const { auth, error } = await parseRequest(request);

  if (error) {
    return error();
  }

  const { linkId } = await params;

  if (!(await canViewLink(auth, linkId))) {
    return unauthorized();
  }

  const website = await getLink(linkId);

  return json(website);
}

export async function POST() {
  return legacyFeatureDisabled('Links');
}

export async function DELETE() {
  return legacyFeatureDisabled('Links');
}
