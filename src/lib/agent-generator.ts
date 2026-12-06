import { prisma } from './prisma';
import { SynthesizedAgent } from './types';
import { AgentBatchSchema, ValidatedAgent } from './agent-schemas';
import { analyzeCohortDiversity, enforceCohortDiversity, DiversityReport } from './agent-diversity';
import { getModel, MODELS, FALLBACK_MODEL, withRetry, hasLlmApiKey } from './gemini';

export interface GenerateAgentsOptions {
  simulationId: string;
  scenarioPrompt: string;
  domain: string;
  agentCount: number;
  useLiveLlm?: boolean;
}

export interface GenerationResult {
  simulationId: string;
  agents: SynthesizedAgent[];
  diversityReport: DiversityReport;
  savedCount: number;
}

// Archetype distribution templates
const ARCHETYPES = [
  'EARLY_ADOPTER',
  'SKEPTIC',
  'PRAGMATIST',
  'CONSERVATIVE',
  'INNOVATOR',
  'REGULATOR',
  'DOMAIN_EXPERT',
  'VALUE_OPTIMIZER',
  'RISK_AVOIDANT',
  'COMMUNITY_LEADER',
] as const;

// Diverse realistic names across backgrounds
const FIRST_NAMES = [
  'Aarav', 'Elena', 'Marcus', 'Devin', 'Priya', 'Karan', 'Sarah', 'Mateo',
  'Chloe', 'Kenji', 'Fatima', 'Liam', 'Zainab', 'Ananya', 'Tariq', 'Siddharth',
  'Mei', 'Carlos', 'Freja', 'Dante', 'Amara', 'Lucas', 'Nia', 'Vikram',
  'Hana', 'Nikolai', 'Leila', 'Julian', 'Sora', 'Kwame', 'Nadia', 'Bao',
  'Rohan', 'Camila', 'Elijah', 'Amina', 'Gabriel', 'Yuki', 'Svetlana', 'Zara',
  'Kofi', 'Maya', 'Dmitri', 'Fatou', 'Arjun', 'Astrid', 'Malik', 'Chiara',
  'Tenzin', 'Noor', 'Javier', 'Ingrid', 'Samir', 'Ayumi', 'Tobias', 'Lina'
];

const LAST_NAMES = [
  'Patel', 'Rostova', 'Vance', 'Zhao', 'Sharma', 'Mehta', 'Lin', 'Morales',
  'Dupont', 'Tanaka', 'Al-Mansoor', 'O\'Connor', 'Hassan', 'Iyer', 'Suleiman',
  'Mukherjee', 'Chen', 'Silva', 'Lindqvist', 'Rossi', 'Adeyemi', 'Santos',
  'Osei', 'Verma', 'Sato', 'Volkov', 'Khoury', 'Mercer', 'Takahashi', 'Mensah',
  'Rahman', 'Nguyen', 'Kapoor', 'Gomez', 'Novak', 'Diallo', 'Banerjee', 'Nielsen',
  'Al-Fassi', 'Fontana', 'Gyasi', 'Larsson', 'Bhat', 'Moretti', 'Dorji', 'Abbas'
];

const LOCATIONS = [
  'San Francisco, CA', 'Austin, TX', 'London, UK', 'Berlin, Germany',
  'Singapore', 'Toronto, Canada', 'Tokyo, Japan', 'Bengaluru, India',
  'Stockholm, Sweden', 'Sydney, Australia', 'New York, NY', 'Seattle, WA',
  'Chicago, IL', 'Paris, France', 'Seoul, South Korea', 'Dublin, Ireland',
];

const EDUCATIONS = [
  'B.S. in Computer Science', 'M.B.A. Strategy & Finance', 'Ph.D. in Policy Studies',
  'B.A. in Economics', 'M.S. in Data Engineering', 'Juris Doctor (JD)',
  'Associate Degree in Operations', 'B.S. in Electrical Engineering',
  'M.S. in Environmental Economics', 'B.A. in Communications & Media',
];

const INCOME_BRACKETS = [
  '$45k - $70k', '$70k - $100k', '$100k - $150k', '$150k - $250k', '$250k+',
];

function isRegulatoryOrPolicyScenario(scenarioPrompt: string, domain: string): boolean {
  const text = `${scenarioPrompt} ${domain}`.toLowerCase();
  return /\b(policy|regulation|regulatory|law|legislation|municipal|government|civic|compliance|zoning|tax|mandate|public sector)\b/.test(
    text
  );
}

/**
 * Generates an individualized synthetic persona tailored to the scenario and domain.
 */
export function generateProceduralAgent(
  index: number,
  scenarioPrompt: string,
  domain: string,
  seed: number = Date.now() + index
): SynthesizedAgent {
  // Interleave global/foreign and Indian names evenly by index so cohorts are always culturally mixed
  const indianFirst = ['Aarav', 'Priya', 'Karan', 'Ananya', 'Rohan', 'Vikram', 'Siddharth', 'Neha', 'Arjun', 'Divya'];
  const indianLast = ['Patel', 'Sharma', 'Mehta', 'Iyer', 'Verma', 'Kapoor', 'Banerjee', 'Nair', 'Rao', 'Kulkarni'];
  const globalFirst = ['Elena', 'Marcus', 'Chloe', 'Kenji', 'Fatima', 'Liam', 'Mateo', 'Mei', 'Freja', 'Dante', 'Amara', 'Lucas', 'Hana', 'Nikolai', 'Camila', 'Gabriel', 'Yuki', 'Zara', 'Tobias', 'Noor'];
  const globalLast = ['Rostova', 'Vance', 'Zhao', 'Lin', 'Morales', 'Dupont', 'Tanaka', 'O\'Connor', 'Hassan', 'Silva', 'Lindqvist', 'Rossi', 'Adeyemi', 'Sato', 'Volkov', 'Mercer', 'Takahashi', 'Gomez', 'Novak', 'Fontana'];

  const useIndian = index % 3 === 0; // ~33% Indian, ~67% diverse global/foreign names
  const firstPool = useIndian ? indianFirst : globalFirst;
  const lastPool = useIndian ? indianLast : globalLast;
  const firstName = firstPool[(Math.abs(seed) + index) % firstPool.length];
  const lastName = lastPool[(Math.abs(seed) + index * 3) % lastPool.length];
  const name = `${firstName} ${lastName}`;
  const rawArchetype = ARCHETYPES[index % ARCHETYPES.length];
  const archetype =
    rawArchetype === 'REGULATOR' && !isRegulatoryOrPolicyScenario(scenarioPrompt, domain)
      ? 'VALUE_OPTIMIZER'
      : rawArchetype;

  // Deterministic but varied psychometrics
  const pseudoRandom = (offset: number) => {
    const x = Math.sin(seed * 0.1 + index * 1.7 + offset) * 10000;
    return Math.round((x - Math.floor(x)) * 100) / 100;
  };

  // Archetype-guided personality baselines
  let baseOpenness = pseudoRandom(1);
  let baseConscientiousness = pseudoRandom(2);
  let baseExtraversion = pseudoRandom(3);
  let baseAgreeableness = pseudoRandom(4);
  let baseNeuroticism = pseudoRandom(5);
  let baseRisk = pseudoRandom(6);
  let baseStubborn = pseudoRandom(7);
  let baseSentiment = (pseudoRandom(8) * 2 - 1); // -1.0 to 1.0

  if (archetype === 'INNOVATOR' || archetype === 'EARLY_ADOPTER') {
    baseOpenness = Math.max(0.70, baseOpenness);
    baseRisk = Math.max(0.65, baseRisk);
    baseSentiment = Math.max(0.35, baseSentiment);
  } else if (archetype === 'SKEPTIC' || archetype === 'RISK_AVOIDANT') {
    baseAgreeableness = Math.min(0.40, baseAgreeableness);
    baseRisk = Math.min(0.30, baseRisk);
    baseStubborn = Math.max(0.65, baseStubborn);
    baseSentiment = Math.min(-0.25, baseSentiment);
  } else if (archetype === 'REGULATOR' || archetype === 'CONSERVATIVE') {
    baseConscientiousness = Math.max(0.75, baseConscientiousness);
    baseRisk = Math.min(0.35, baseRisk);
    baseStubborn = Math.max(0.60, baseStubborn);
  } else if (archetype === 'PRAGMATIST' || archetype === 'VALUE_OPTIMIZER') {
    baseSentiment = Math.max(-0.2, Math.min(0.25, baseSentiment)); // near-neutral
    baseConscientiousness = Math.max(0.60, baseConscientiousness);
  }

  // Domain-specific roles
  const domainLower = domain.toLowerCase();
  let role = 'Stakeholder';
  if (domainLower.includes('fleet') || domainLower.includes('transit') || domainLower.includes('mobility')) {
    const roles = [
      'Regional Fleet Director', 'Transit Safety Regulator', 'Independent Operator',
      'Driver Union Steward', 'Commercial Logistics Buyer', 'City Planning Commissioner',
      'EV Infrastructure Tech Lead', 'Commuter Association Lead', 'Public Transit Analyst'
    ];
    role = roles[index % roles.length];
  } else if (domainLower.includes('saas') || domainLower.includes('tech') || domainLower.includes('software')) {
    const roles = [
      'VP of Engineering', 'Security & Compliance Officer', 'Staff DevOps Engineer',
      'Chief Product Officer', 'Enterprise Procurement VP', 'Growth Strategist',
      'Seed-stage Founder', 'IT Operations Lead', 'Mid-market Finance Director'
    ];
    role = roles[index % roles.length];
  } else {
    const roles = [
      'Department Lead', 'Risk & Compliance Officer', 'Operations Specialist',
      'Strategic Planning VP', 'Budget Analyst', 'Policy Advisor',
      'End-User Representative', 'Commercial Partnerships Lead'
    ];
    role = roles[index % roles.length];
  }

  // Formulate beliefs, motivations, and goals reflecting role & archetype
  const beliefs = [
    `Believes that ${scenarioPrompt.slice(0, 40)}... must prioritize operational safety over speed.`,
    `Maintains that accountability metrics are critical for stakeholder trust in ${domain}.`,
    `Views rapid top-down changes with ${baseRisk < 0.4 ? 'high caution' : 'optimism'}.`,
  ];

  const motivations = [
    `Preserve organizational credibility and minimize compliance liabilities.`,
    `Optimize capital allocation and avoid stranded asset risk.`,
  ];

  const goals = [
    `Secure enforceable safety safeguards before endorsing full deployment.`,
    `Ensure transparent reporting mechanisms across all operational tiers.`,
  ];

  const stanceSummaries = [
    `Cautiously supportive pending formal regulatory alignment and auditing.`,
    `Skeptical of timeline feasibility; demands phased regional pilot.`,
    `Strongly favors adoption to capture first-mover operational efficiencies.`,
    `Opposes immediate rollout until liability terms are fully resolved.`,
    `Pragmatically neutral; assessing total cost of ownership against benefits.`,
  ];
  const stance = stanceSummaries[(seed + index) % stanceSummaries.length];

  return {
    name,
    avatarSeed: `${firstName.toLowerCase()}-${index}`,
    role,
    archetype,
    demographics: {
      age: 24 + ((seed + index * 3) % 48), // 24 to 72
      location: LOCATIONS[(seed + index) % LOCATIONS.length],
      education: EDUCATIONS[(seed + index) % EDUCATIONS.length],
      occupation: role,
      incomeBracket: INCOME_BRACKETS[(seed + index) % INCOME_BRACKETS.length],
    },
    psychometrics: {
      openness: baseOpenness,
      conscientiousness: baseConscientiousness,
      extraversion: baseExtraversion,
      agreeableness: baseAgreeableness,
      neuroticism: baseNeuroticism,
      riskTolerance: baseRisk,
    },
    beliefs,
    motivations,
    goals,
    baselineSentiment: Math.round(baseSentiment * 100) / 100,
    currentSentiment: Math.round(baseSentiment * 100) / 100,
    currentStance: stance,
    stubbornness: Math.round(baseStubborn * 100) / 100,
    influenceScore: Math.round((0.30 + pseudoRandom(9) * 0.60) * 100) / 100,
  };
}

/**
 * Generates an LLM-synthesized batch of agents using Gemini structured output.
 */
async function generateLlmBatch(
  scenarioPrompt: string,
  domain: string,
  batchCount: number,
  batchIndex: number
): Promise<SynthesizedAgent[]> {
  const model = getModel(MODELS.NETWORK_GENERATION, {
    temperature: 0.85,
    topP: 0.95,
  });

  const includeRegulators = isRegulatoryOrPolicyScenario(scenarioPrompt, domain);
  const audienceGuidance = includeRegulators
    ? 'Include relevant regulators, policy analysts, operators, skeptics, and affected citizens/businesses.'
    : 'Generate personas grounded in the actual target audience (everyday consumers, buyers, practitioners, skeptics, budget-constrained users, and incumbent-loyalists). Do NOT overpopulate with regulators or C-suite executives unless the scenario explicitly targets them.';

  const prompt = `You are the Scenara Multi-Agent Persona Engine.
Generate an array of exactly ${batchCount} distinct, realistic human agent personas for a simulation world.

SCENARIO:
"${scenarioPrompt}"

DOMAIN:
${domain}

REQUIREMENTS:
1. Every agent must have a distinct demographic, professional background, financial constraint, risk tolerance, and technology adoption level.
2. Name Diversity: Use a balanced mix of international/foreign names (e.g., American, European, East Asian, Middle Eastern, African, Latin American) AND Indian names—do NOT use only Indian names or only foreign names, and never repeat first or last names across agents in the batch.
3. ${audienceGuidance}
4. Ensure genuine ideological and sentiment diversity in EVERY batch—never make everyone agree or lean positive:
   - ~35% strong skeptics/critics/incumbent-loyalists with negative "baselineSentiment" (-0.85 to -0.20) and critical "currentStance".
   - ~25% undecided/budget-constrained pragmatists with neutral "baselineSentiment" (-0.15 to 0.15).
   - ~40% conditional supporters/early adopters/innovators with positive "baselineSentiment" (0.20 to 0.85).
5. Include specific, concrete beliefs, motivations, goals, and an independent initial stance related to the scenario.
6. Output valid JSON adhering strictly to this schema:
{
  "agents": [
    {
      "name": "Full Name",
      "avatarSeed": "short-seed-name",
      "role": "Specific Job Title",
      "archetype": "EARLY_ADOPTER | SKEPTIC | PRAGMATIST | CONSERVATIVE | INNOVATOR | REGULATOR | DOMAIN_EXPERT | VALUE_OPTIMIZER | RISK_AVOIDANT | COMMUNITY_LEADER",
      "demographics": {
        "age": 35,
        "location": "City, Country or State",
        "education": "Degree Name",
        "occupation": "Occupation Title",
        "incomeBracket": "$100k - $150k"
      },
      "psychometrics": {
        "openness": 0.8,
        "conscientiousness": 0.7,
        "extraversion": 0.6,
        "agreeableness": 0.5,
        "neuroticism": 0.3,
        "riskTolerance": 0.7
      },
      "beliefs": ["belief 1", "belief 2", "belief 3"],
      "motivations": ["motivation 1", "motivation 2"],
      "goals": ["goal 1", "goal 2"],
      "baselineSentiment": "number (-1.0 to 1.0: use negative e.g. -0.65 for skeptics/opposed, ~0.0 for neutral, positive e.g. 0.55 for supporters)",
      "currentSentiment": "number (must equal baselineSentiment initially)",
      "currentStance": "One clear sentence stating their initial position on the scenario.",
      "stubbornness": 0.6,
      "influenceScore": 0.7
    }
  ]
}

Only return the JSON object, nothing else.`;

  const executeGeneration = async (modelName: string): Promise<string> => {
    const model = getModel(modelName, {
      responseMimeType: 'application/json',
      temperature: 0.7,
      topP: 0.95,
      maxOutputTokens: 3500,
    });
    return withRetry(async () => {
      const result = await model.generateContent(prompt);
      const text = result.response.text().trim();
      let cleaned = text;
      if (cleaned.startsWith('```json')) {
        cleaned = cleaned.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      } else if (cleaned.startsWith('```')) {
        cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');
      }
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        cleaned = cleaned.slice(firstBrace, lastBrace + 1);
      }
      JSON.parse(cleaned); // Validate JSON inside retry/fallback boundary
      return cleaned;
    }, 2, 500, 60000);
  };

  let response: string;
  try {
    response = await executeGeneration(MODELS.NETWORK_GENERATION);
  } catch (primaryErr) {
    console.warn(`[llm] Primary model ${MODELS.NETWORK_GENERATION} failed for agent generation (${(primaryErr as Error).message}). Falling back to ${FALLBACK_MODEL}...`);
    response = await executeGeneration(FALLBACK_MODEL);
  }

  // Parse JSON
  let cleaned = response.trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.replace(/^```json\s*/, '').replace(/\s*```$/, '');
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');
  }

  const rawJson = JSON.parse(cleaned);
  const validated = AgentBatchSchema.parse(rawJson);
  return validated.agents;
}

/**
 * Main entry point: Generates 10-100+ agents for a simulation, enforces diversity, and saves them in batches to the database.
 */
export async function generateAgentCohort(options: GenerateAgentsOptions): Promise<GenerationResult> {
  const { simulationId, scenarioPrompt, domain, agentCount, useLiveLlm = false } = options;
  const count = Math.max(5, Math.min(250, agentCount));
  let generatedAgents: SynthesizedAgent[] = [];

  const apiKeyPresent = hasLlmApiKey();

  if (useLiveLlm) {
    if (!apiKeyPresent) {
      throw new Error(
        'GROQ_API_KEY or NVIDIA_API_KEY is required for live LLM agent generation. Procedural fallback is strictly prohibited in live AI mode.'
      );
    }
    const batchSize = 5;
    const totalBatches = Math.ceil(count / batchSize);
    const concurrency = 4;

    for (let b = 0; b < totalBatches; b += concurrency) {
      const chunkPromises: Promise<SynthesizedAgent[]>[] = [];
      for (let j = b; j < Math.min(b + concurrency, totalBatches); j++) {
        const remaining = count - j * batchSize;
        const currentBatchTarget = Math.min(batchSize, remaining);
        if (currentBatchTarget > 0) {
          chunkPromises.push(generateLlmBatch(scenarioPrompt, domain, currentBatchTarget, j));
        }
      }
      const batches = await Promise.all(chunkPromises);
      for (const batch of batches) {
        generatedAgents.push(...batch);
      }
    }
  } else {
    // Explicit procedural generation for unit tests and deterministic benchmarking
    for (let i = 0; i < count; i++) {
      generatedAgents.push(generateProceduralAgent(i, scenarioPrompt, domain));
    }
  }

  // Enforce uniqueness and eliminate any near-duplicates
  const distinctAgents = enforceCohortDiversity(generatedAgents);

  // Validate diversity
  const diversityReport = analyzeCohortDiversity(distinctAgents);

  // Save to database in batches
  const savedCount = await saveAgentsBatch(simulationId, distinctAgents);

  return {
    simulationId,
    agents: distinctAgents,
    diversityReport,
    savedCount,
  };
}

/**
 * Persists an array of agents to PostgreSQL in batches, and creates initial snapshots.
 */
export async function saveAgentsBatch(
  simulationId: string,
  agents: SynthesizedAgent[],
  batchSize: number = 25
): Promise<number> {
  let savedTotal = 0;

  for (let i = 0; i < agents.length; i += batchSize) {
    const chunk = agents.slice(i, i + batchSize);

    await prisma.agent.createMany({
      data: chunk.map((a) => ({
        simulationId,
        name: a.name,
        avatarSeed: a.avatarSeed,
        role: a.role,
        archetype: a.archetype,
        demographics: JSON.stringify(a.demographics),
        psychometrics: JSON.stringify(a.psychometrics),
        beliefs: JSON.stringify(a.beliefs),
        motivations: JSON.stringify(a.motivations),
        goals: JSON.stringify(a.goals),
        baselineSentiment: a.baselineSentiment,
        currentSentiment: a.currentSentiment,
        currentStance: a.currentStance,
        stubbornness: a.stubbornness,
        influenceScore: a.influenceScore,
      })),
    });

    savedTotal += chunk.length;
  }

  // Update simulation status
  await prisma.simulation.update({
    where: { id: simulationId },
    data: {
      agentCount: savedTotal,
      status: 'READY',
    },
  });

  return savedTotal;
}

