import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthFromRequest } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import { generateIntelligenceReport } from '@/lib/analytics-engine';
import { hasLlmApiKey } from '@/lib/gemini';
import { getUserLlmConfig } from '@/lib/user-llm';
import { IntelligenceReportSchema } from '@/lib/analytics-schemas';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  const { id } = await params;
  const sim = await prisma.simulation.findUnique({ where: { id } });
  if (!sim || sim.userId !== auth.userId) return apiError('Simulation not found', 404);

  const url = new URL(req.url);
  const regenerate = url.searchParams.get('regenerate') === 'true';

  // Check if report already exists in DB
  const existingResult = await prisma.simulationResult.findUnique({
    where: { simulationId: id },
  });

  if (existingResult?.fullReport && sim.status === 'COMPLETED' && !regenerate) {
    try {
      const parsed = IntelligenceReportSchema.parse(JSON.parse(existingResult.fullReport));
      return apiSuccess({ report: parsed, cached: true });
    } catch {
      // Re-generate if schema out of date
    }
  }

  // Generate fresh report
  try {
    const userLlm = await getUserLlmConfig(auth.userId);
    const hasApiKey = hasLlmApiKey() || Boolean(userLlm?.enabled && userLlm.verified);
    const report = await generateIntelligenceReport(id, { useLiveLlm: hasApiKey });
    return apiSuccess({ report, cached: false });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return apiError(`Failed to generate analytics report: ${msg}`, 500);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  const { id } = await params;
  const sim = await prisma.simulation.findUnique({ where: { id } });
  if (!sim || sim.userId !== auth.userId) return apiError('Simulation not found', 404);

  try {
    const userLlm = await getUserLlmConfig(auth.userId);
    const hasApiKey = hasLlmApiKey() || Boolean(userLlm?.enabled && userLlm.verified);
    const report = await generateIntelligenceReport(id, { useLiveLlm: hasApiKey });
    return apiSuccess({ report, regenerated: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return apiError(`Failed to generate analytics report: ${msg}`, 500);
  }
}

