import { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthFromRequest } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import { getModel, MODELS, FALLBACK_MODEL, hasLlmApiKey, runWithUserLlm } from '@/lib/gemini';
import { getUserLlmConfig } from '@/lib/user-llm';

const ArchetypesRequestSchema = z.object({
  scenarioPrompt: z.string().min(3).max(15000),
  simulationType: z.string().optional(),
  domain: z.string().optional(),
  audienceDescription: z.string().optional(),
  additionalDetails: z.string().optional(),
});

function buildDynamicFallbackArchetypes(prompt: string, domain: string, simType: string): string[] {
  const text = `${prompt} ${domain} ${simType}`.toLowerCase();
  if (text.includes('b2b') || text.includes('saas') || text.includes('enterprise')) {
    return [
      'VP of Engineering',
      'Procurement Gatekeeper',
      'Startup Founder',
      'IT Security Reviewer',
      'Operations Manager',
      'ROI-Focused CFO',
    ];
  }
  if (text.includes('fintech') || text.includes('bank') || text.includes('payment') || text.includes('crypto')) {
    return [
      'Risk-Averse Saver',
      'High-Frequency Trader',
      'Compliance Officer',
      'Fee-Sensitive Freelancer',
      'SMB Finance Lead',
      'Digital-First Millennial',
    ];
  }
  if (text.includes('health') || text.includes('medical') || text.includes('fitness') || text.includes('clinic')) {
    return [
      'Chronic Care Patient',
      'Busy Clinician',
      'Privacy-First Caregiver',
      'Preventive Wellness Seeker',
      'Insurance Cost Watchdog',
      'Hospital Admin',
    ];
  }
  if (text.includes('policy') || text.includes('city') || text.includes('tax') || text.includes('regulation')) {
    return [
      'Small Business Owner',
      'Urban Commuter',
      'Fiscal Conservative',
      'Community Organizer',
      'Policy Analyst',
      'First-Time Homebuyer',
    ];
  }
  const topicLabel = (domain || simType || 'Market').trim();
  return [
    `${topicLabel} Early Adopter`,
    'Price-Sensitive Buyer',
    'Incumbent Loyalist',
    'Power User',
    'Skeptical Evaluator',
    'Impulse Decision-Maker',
  ];
}

export async function POST(req: NextRequest) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  try {
    const body = await req.json();
    const parsed = ArchetypesRequestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(parsed.error.errors[0].message, 400);
    }

    const {
      scenarioPrompt,
      simulationType = 'product',
      domain = '',
      audienceDescription = '',
      additionalDetails = '',
    } = parsed.data;

    const userLlm = await getUserLlmConfig(auth.userId);
    const activeUserLlm = userLlm?.enabled && userLlm.verified ? userLlm : null;

    const archetypes = await runWithUserLlm(activeUserLlm, async () => {
      if (!hasLlmApiKey()) {
        return buildDynamicFallbackArchetypes(scenarioPrompt, domain, simulationType);
      }

      const prompt = `Generate 6 distinct, realistic persona archetypes (2 to 4 words each) who would react to and debate the following scenario. Make them specific to this exact idea—never generic.

Scenario Type: ${simulationType}
Domain: ${domain || 'General'}
Idea / Scenario: ${scenarioPrompt}
${additionalDetails ? `Additional Details: ${additionalDetails}` : ''}
${audienceDescription ? `Target Audience Context: ${audienceDescription}` : ''}

Return ONLY a JSON object in this exact format:
{"archetypes": ["Archetype 1", "Archetype 2", "Archetype 3", "Archetype 4", "Archetype 5", "Archetype 6"]}`;

      const tryModel = async (modelName: string) => {
        const model = getModel(modelName, {
          responseMimeType: 'application/json',
          temperature: 0.7,
          maxOutputTokens: 256,
        });
        const res = await model.generateContent(prompt);
        const raw = res.response.text().trim();
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        const jsonStr = jsonMatch ? jsonMatch[0] : raw;
        const data = JSON.parse(jsonStr);
        if (Array.isArray(data?.archetypes) && data.archetypes.length >= 3) {
          return data.archetypes
            .map((x: unknown) => String(x).trim())
            .filter(Boolean)
            .slice(0, 8);
        }
        throw new Error('Invalid archetypes JSON');
      };

      try {
        return await tryModel(MODELS.NETWORK_GENERATION);
      } catch {
        try {
          if (!activeUserLlm) {
            return await tryModel(FALLBACK_MODEL);
          }
        } catch {
          // Fall through to contextual fallback
        }
        return buildDynamicFallbackArchetypes(scenarioPrompt, domain, simulationType);
      }
    });

    return apiSuccess({ archetypes });
  } catch (err) {
    console.error('[archetypes POST]', err);
    return apiError('Failed to generate persona archetypes', 500);
  }
}
