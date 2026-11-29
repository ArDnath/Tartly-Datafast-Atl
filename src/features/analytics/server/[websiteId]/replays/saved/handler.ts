import { z } from 'zod';
import { getSavedReplays } from '@/features/analytics/server/queries/sessionReplay';
import { canUseWebsiteFeature } from '@/lib/feature-access';
import { describePlansWithFeature } from '@/lib/plans';
import { parseRequest } from '@/lib/request';
import { forbidden, json, unauthorized } from '@/lib/response';
import { pagingParams, searchParams } from '@/lib/schema';
import { canViewWebsite } from '@/permissions';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const schema = z.object({
    ...pagingParams,
    ...searchParams,
  });

  const { auth, query, error } = await parseRequest(request, schema);

  if (error) {
    return error();
  }

  const { websiteId } = await params;

  if (!(await canViewWebsite(auth, websiteId))) {
    return unauthorized();
  }

  if (!(await canUseWebsiteFeature(auth, websiteId, 'session_replay'))) {
    return forbidden({
      code: 'plan_feature_required',
      feature: 'session_replay',
      message: `Session replay is included in the ${describePlansWithFeature('session_replay')} plan.`,
    });
  }

  const data = await getSavedReplays(websiteId, query);

  return json(data);
}
