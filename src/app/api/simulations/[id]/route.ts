import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthFromRequest } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';

// Strict ownership check helper
async function getOwnedSimulation(simulationId: string, userId: string) {
  if (!simulationId || !userId) return null;
  const sim = await prisma.simulation.findUnique({ where: { id: simulationId } });
  if (!sim) return null;
  if (sim.userId !== userId) return null; // ownership isolation
  return sim;
}

// GET /api/simulations/:id
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  const { id } = await params;
  const lite = req.nextUrl.searchParams.get('lite') === '1';

  const full = await prisma.simulation.findFirst({
    where: { id, userId: auth.userId },
    include: {
      agents: lite
        ? true
        : {
            include: {
              memories: {
                orderBy: { roundNumber: 'asc' },
                take: 15,
              },
            },
          },
      relationships: !lite,
      rounds: {
        orderBy: { roundNumber: 'asc' },
        include: {
          interactions: lite ? { take: 40, orderBy: { createdAt: 'desc' } } : true,
          snapshots: true,
        },
      },
      result: lite
        ? {
            select: {
              id: true,
              simulationId: true,
              executiveSummary: true,
              sentimentBreakdown: true,
              keyFrictionPoints: true,
              strategicRecommendations: true,
              unexpectedFindings: true,
            },
          }
        : true,
      workerJob: {
        select: {
          status: true,
          lastError: true,
          attempts: true,
        },
      },
    },
  });
  if (!full) return apiError('Simulation not found', 404);
  return apiSuccess({ simulation: full });
}

// DELETE /api/simulations/:id
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  const { id } = await params;
  const sim = await getOwnedSimulation(id, auth.userId);
  if (!sim) return apiError('Simulation not found', 404);

  await prisma.simulation.delete({ where: { id } });
  return apiSuccess({ deleted: true });
}
