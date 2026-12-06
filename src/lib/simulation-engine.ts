import { prisma } from './prisma';
import { getModel, MODELS, FALLBACK_MODEL, PRICING, RATE_LIMITS, withRetry, RateLimiter, hasLlmApiKey, runWithUserLlm } from './gemini';
import { getUserLlmConfig } from './user-llm';
import {
  AgentResponse,
  AgentResponseSchema,
  ScheduledInteraction,
  RoundAnalytics,
  SimulationExecutionConfig,
  SimulationCostTracker,
  Stance,
} from './simulation-schemas';
import { scheduleRoundInteractions, SchedulerAgent, SchedulerRelationship } from './interaction-scheduler';
import { retrieveAgentMemories, createAgentMemory, evaluateBeliefUpdate } from './memory-engine';
import { generateAgentCohort } from './agent-generator';
import { generateSocialNetwork } from './network-generator';
import { generateIntelligenceReport } from './analytics-engine';

const rateLimiter = new RateLimiter(
  RATE_LIMITS.RPM,
  50,
  process.env.DISTRIBUTED_RATE_LIMIT === 'true'
);

/**
 * Concurrency runner: executes an array of async task functions with a concurrency bound.
 */
async function runWithConcurrency<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results: T[] = [];
  let index = 0;

  async function worker() {
    while (index < tasks.length) {
      const currentIndex = index++;
      results[currentIndex] = await tasks[currentIndex]();
    }
  }

  const workers = Array.from({ length: Math.min(limit, tasks.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

/**
 * Builds the LLM prompt for generating an agent's response in character.
 * Enforces concise decision rationales and strictly forbids hidden chain-of-thought.
 */
function buildAgentPrompt(params: {
  sender: SchedulerAgent;
  recipient?: SchedulerAgent | null;
  scenarioPrompt: string;
  domain: string;
  interaction: ScheduledInteraction;
  retrievedMemories: string[];
  roundNumber?: number;
  totalRounds?: number;
  previousRoundContext?: string;
}): string {
  const {
    sender,
    recipient,
    scenarioPrompt,
    domain,
    interaction,
    retrievedMemories,
    roundNumber = 1,
    totalRounds = 3,
    previousRoundContext,
  } = params;

  const roundDirective =
    roundNumber <= 1
      ? `ROUND 1 — INITIAL REACTIONS:
Evaluate this scenario for the first time based on your persona, background, interests, and beliefs. Give an authentic initial reaction, highlight concrete opportunities or risks, and state your starting stance.`
      : roundNumber < totalRounds
      ? `ROUND ${roundNumber} OF ${totalRounds} — DISCUSSION & DEBATE:
Review the arguments and objections raised in previous rounds below. Challenge weak assumptions, engage with opposing or supporting viewpoints, and decide whether peer evidence causes you to reconsider or strengthen your stance (set opinionShifted: true if your position shifted).`
      : `ROUND ${roundNumber} OF ${totalRounds} — FINAL OPINIONS & VERDICT:
Synthesize everything discussed across earlier rounds and your personal memories. Deliver your final conclusion, confidence level, any belief changes, and concrete recommendations.`;

  return `You are simulating a specific synthetic persona in a realistic multi-agent society.

SCENARIO CONTEXT:
Domain: ${domain}
Scenario: ${scenarioPrompt}

${roundDirective}
${previousRoundContext ? `\nPREVIOUS ROUND HIGHLIGHTS:\n${previousRoundContext}\n` : ''}
YOUR PERSONA:
Name: ${sender.name}
Role: ${sender.role}
Archetype: ${sender.archetype}
Current Baseline Sentiment: ${sender.currentSentiment.toFixed(2)} (-1.0 Opposed to +1.0 Supportive)
Current Stance: ${sender.currentStance}
Stubbornness: ${sender.stubbornness.toFixed(2)} (Higher means less likely to yield)
Core Beliefs:
${sender.beliefs.map((b) => `- ${b}`).join('\n')}

PAST RELEVANT MEMORIES (What you personally remember):
${retrievedMemories.length > 0 ? retrievedMemories.map((m) => `- ${m}`).join('\n') : 'No specific past memories on this topic.'}

INTERACTION DETAILS:
Dialogue Act: ${interaction.dialogueAct}
Topic: ${interaction.topic}
${
  recipient
    ? `Speaking to: ${recipient.name} (${recipient.role}, Current Stance: ${recipient.currentStance})
Relationship with ${recipient.name}:
- Trust Score: ${(interaction.trustScore ?? 0.5).toFixed(2)} (0 to 1)
- Influence: ${(interaction.influenceStrength ?? 0.5).toFixed(2)} (0 to 1)
- Ideological Similarity: ${(interaction.ideologicalSimilarity ?? 0.0).toFixed(2)} (-1 Opposed to +1 Aligned)`
    : 'Speaking in: Public Broadcast or Internal Deliberation'
}
${interaction.previousArgument ? `Previous Argument Addressed to You: "${interaction.previousArgument}"` : ''}

INSTRUCTIONS:
1. Speak strictly in your synthetic persona's voice, reflecting your background, financial constraints, role, and beliefs.
2. Independent Critical Reasoning & Sentiment Fidelity:
   - Do NOT agree with the idea or other agents just to be polite, and do NOT drift toward generic positivity.
   - Match your persona's Current Baseline Sentiment (${sender.currentSentiment.toFixed(2)}): if negative (< 0), voice genuine skepticism, pushback, or opposition ("OPPOSED" or "LEANING_OPPOSED", negative sentiment) unless compelling peer evidence truly changed your mind ("opinionShifted": true); if neutral (-0.15 to 0.15), weigh trade-offs critically; if positive (> 0), state concrete benefits while still noting real constraints.
   - You may revise or contradict your own earlier argument if new evidence in the discussion warrants it; otherwise hold your ground (do NOT force opinionShifted: true).
3. In ${interaction.dialogueAct} mode:
   - If DISAGREEMENT or DEBATE: Present clear, evidence-based counterarguments or challenge weak assumptions.
   - If AGREEMENT: Validate specific points while noting any remaining conditions or caveats.
   - If QUESTIONING: Interrogate practical, pricing, trust, or feasibility assumptions.
   - If EVIDENCE_SHARING: Provide realistic domain evidence or substitute comparisons.
   - If PUBLIC_BROADCAST: Make a grounded public statement reflecting your stance.
   - If INTERNAL_DELIBERATION: Weigh trade-offs honestly, including willingness to pay or adopt.
4. Concise & High-Signal Output:
   - Keep every field brief, concrete, and focused only on what matters (no filler, no greetings/pleasantries, no repeating the scenario).
   - "message" must be 25-70 words (2-3 crisp sentences max).
5. Decision Rationale: Provide a concise 1-sentence explanation of why you took this stance.
6. STRICT PROHIBITION: Do NOT include any hidden chain-of-thought, reasoning steps, internal monologue, or meta-commentary. Output ONLY valid JSON matching the schema below.

JSON SCHEMA REQUIREMENT:
{
  "message": "Concise, direct message (25-70 words, 2-3 sentences max, no filler)",
  "stance": "SUPPORTIVE" | "LEANING_SUPPORTIVE" | "NEUTRAL" | "LEANING_OPPOSED" | "OPPOSED",
  "sentiment": number (-1.0 to 1.0),
  "supportingArgument": "Core claim in 1 concise sentence",
  "evidenceOrObjection": "Specific evidence, price/adoption constraint, or objection in 1 concise sentence",
  "decisionRationale": "1-sentence justification for your stance",
  "opinionShifted": false
}`;
}

/**
 * Deterministic semantic response generator for testing and offline isolation.
 * Computes stance, message, and rationale based on agent psychometrics and interaction parameters.
 */
function generateDeterministicResponse(
  sender: SchedulerAgent,
  recipient: SchedulerAgent | null | undefined,
  interaction: ScheduledInteraction,
  retrievedMemories: string[]
): AgentResponse {
  let sentiment = sender.currentSentiment;
  let stance: Stance = 'NEUTRAL';

  if (interaction.dialogueAct === 'DISAGREEMENT' || interaction.dialogueAct === 'DEBATE') {
    sentiment = Math.max(-1.0, sender.currentSentiment - (interaction.ideologicalSimilarity && interaction.ideologicalSimilarity < 0 ? 0.10 : 0.05));
  } else if (interaction.dialogueAct === 'AGREEMENT') {
    sentiment = Math.min(1.0, sender.currentSentiment + 0.05);
  }

  if (sentiment >= 0.4) stance = 'SUPPORTIVE';
  else if (sentiment >= 0.1) stance = 'LEANING_SUPPORTIVE';
  else if (sentiment > -0.1) stance = 'NEUTRAL';
  else if (sentiment > -0.4) stance = 'LEANING_OPPOSED';
  else stance = 'OPPOSED';

  const partnerText = recipient ? `with ${recipient.name}` : 'on public record';
  const memoryContext = retrievedMemories.length > 0 ? ` Drawing on past observations regarding ${interaction.topic},` : '';

  const message = `As ${sender.role}, I consider the implications for ${interaction.topic}.${memoryContext} In our discussion ${partnerText}, my position remains that we must balance economic viability against stakeholder equity.`;
  const supportingArgument = `Implementation of ${interaction.topic} requires proportional oversight and balanced risk mitigation.`;
  const evidenceOrObjection = `Observed structural constraints in ${interaction.topic} necessitate phased rollouts.`;
  const decisionRationale = `Position adopted based on role priorities as ${sender.role} and current belief alignment.`;

  return {
    message,
    stance,
    sentiment: Math.round(sentiment * 100) / 100,
    supportingArgument,
    evidenceOrObjection,
    targetAgentId: recipient?.id,
    decisionRationale,
    opinionShifted: false,
  };
}

/**
 * Generate agent response via Gemini API with rate limiting and retry handling.
 */
async function generateAgentResponseWithLLM(
  prompt: string,
  costTracker: SimulationCostTracker
): Promise<AgentResponse> {
  await rateLimiter.throttle();

  const executeWithModel = async (modelName: string): Promise<AgentResponse> => {
    return withRetry(async () => {
      const model = getModel(modelName, {
        responseMimeType: 'application/json',
        temperature: 0.7,
        maxOutputTokens: 800,
      });

      const result = await model.generateContent(prompt);
      let rawText = result.response.text().trim();
      if (rawText.startsWith('```json')) {
        rawText = rawText.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      } else if (rawText.startsWith('```')) {
        rawText = rawText.replace(/^```\s*/, '').replace(/\s*```$/, '');
      }

      // Estimate token usage
      const approxInputTokens = Math.ceil(prompt.length / 4);
      const approxOutputTokens = Math.ceil(rawText.length / 4);
      costTracker.totalInputTokens += approxInputTokens;
      costTracker.totalOutputTokens += approxOutputTokens;
      costTracker.totalApiCalls += 1;

      const rates = (PRICING as Record<string, { inputPerMillion: number; outputPerMillion: number }>)[modelName] || PRICING['qwen/qwen3.8-27b'];
      costTracker.totalCostUSD +=
        (approxInputTokens / 1_000_000) * rates.inputPerMillion +
        (approxOutputTokens / 1_000_000) * rates.outputPerMillion;

      const parsedJson = JSON.parse(rawText);
      return AgentResponseSchema.parse(parsedJson);
    }, 2, 500, 45000);
  };

  const primaryModel = process.env.GROQ_MODEL_INTERACTION || process.env.GROQ_MODEL || MODELS.AGENT_INTERACTION;
  try {
    return await executeWithModel(primaryModel);
  } catch (primaryErr) {
    console.warn(`[llm] Primary model ${primaryModel} failed (${(primaryErr as Error).message}). Falling back to ${FALLBACK_MODEL}...`);
    return await executeWithModel(FALLBACK_MODEL);
  }
}

/**
 * Executes a single scheduled interaction, updating beliefs, creating memories, and persisting to PostgreSQL.
 */
export async function executeInteraction(params: {
  interaction: ScheduledInteraction;
  simulation: { id: string; scenarioPrompt: string; domain: string; totalRounds?: number };
  roundId: string;
  roundNumber: number;
  costTracker: SimulationCostTracker;
  dryRun?: boolean;
  previousRoundContext?: string;
}) {
  const { interaction, simulation, roundId, roundNumber, costTracker, dryRun = false, previousRoundContext } = params;

  // 1. Fetch sender and recipient
  // 1. Load sender and recipient from PostgreSQL concurrently
  const [senderRecord, recipientRecord] = await Promise.all([
    prisma.agent.findUnique({ where: { id: interaction.senderId } }),
    interaction.recipientId
      ? prisma.agent.findUnique({ where: { id: interaction.recipientId } })
      : Promise.resolve(null),
  ]);
  if (!senderRecord) throw new Error(`Sender agent ${interaction.senderId} not found`);

  const sender: SchedulerAgent = {
    id: senderRecord.id,
    name: senderRecord.name,
    role: senderRecord.role,
    archetype: senderRecord.archetype,
    influenceScore: senderRecord.influenceScore,
    currentSentiment: senderRecord.currentSentiment,
    currentStance: senderRecord.currentStance,
    stubbornness: senderRecord.stubbornness,
    beliefs: JSON.parse(senderRecord.beliefs || '[]'),
  };

  const recipient: SchedulerAgent | null = recipientRecord
    ? {
        id: recipientRecord.id,
        name: recipientRecord.name,
        role: recipientRecord.role,
        archetype: recipientRecord.archetype,
        influenceScore: recipientRecord.influenceScore,
        currentSentiment: recipientRecord.currentSentiment,
        currentStance: recipientRecord.currentStance,
        stubbornness: recipientRecord.stubbornness,
        beliefs: JSON.parse(recipientRecord.beliefs || '[]'),
      }
    : null;

  // 2. Retrieve memories for sender
  const senderMemories = await retrieveAgentMemories({
    agentId: sender.id,
    simulationId: simulation.id,
    currentRound: roundNumber,
    topic: interaction.topic,
    counterpartAgentId: recipient?.id,
    limit: 3,
  });

  const memorySnippets = senderMemories.map((m) => m.content);

  // 3. Generate response
  let response: AgentResponse;
  const hasGeminiKey = hasLlmApiKey();

  if (dryRun) {
    response = generateDeterministicResponse(sender, recipient, interaction, memorySnippets);
    costTracker.totalApiCalls += 1;
    costTracker.totalInputTokens += 350;
    costTracker.totalOutputTokens += 150;
  } else {
    if (!hasGeminiKey) {
      throw new Error(
        'GROQ_API_KEY or NVIDIA_API_KEY is required for live AI simulation. Procedural fallback is strictly prohibited in production mode. Pass dryRun: true only in explicit deterministic test environments.'
      );
    }
    const prompt = buildAgentPrompt({
      sender,
      recipient,
      scenarioPrompt: simulation.scenarioPrompt,
      domain: simulation.domain,
      interaction,
      retrievedMemories: memorySnippets,
      roundNumber,
      totalRounds: simulation.totalRounds ?? 3,
      previousRoundContext,
    });
    response = await generateAgentResponseWithLLM(prompt, costTracker);
  }

  // 4. If dyadic, evaluate belief update for the recipient using Module 3's engine
  let recipientSentimentDelta = 0.0;
  const postLlmWrites: Promise<unknown>[] = [];

  if (recipient) {
    const argumentSalience = Math.min(1.0, 0.40 + (interaction.influenceStrength || 0.5) * 0.40);
    const beliefEval = await evaluateBeliefUpdate({
      agentId: recipient.id,
      simulationId: simulation.id,
      roundNumber,
      counterpartId: sender.id,
      incomingArgument: response.supportingArgument,
      argumentTopic: interaction.topic,
      argumentSalience,
      argumentDirection: response.sentiment,
      trustScore: interaction.trustScore ?? 0.50,
    });

    recipientSentimentDelta = beliefEval.sentimentDelta;

    // Record social memory for recipient
    postLlmWrites.push(
      createAgentMemory({
        simulationId: simulation.id,
        agentId: recipient.id,
        roundNumber,
        category: 'SOCIAL',
        memoryType: 'INTERACTION',
        content: `Discussed ${interaction.topic} with ${sender.name}. Argument: "${response.supportingArgument}"`,
        salience: argumentSalience,
        topic: interaction.topic,
        counterpartAgentId: sender.id,
        sentimentShift: beliefEval.sentimentDelta,
      })
    );
  }

  // 5. Record episodic memory for sender & persist sender opinion evolution in Round 2+
  let senderSentimentDelta = 0.0;
  if (roundNumber >= 2 && (response.opinionShifted || Math.abs(response.sentiment - sender.currentSentiment) >= 0.05)) {
    const damping = Math.max(0.2, 1.0 - sender.stubbornness * 0.5);
    const rawDelta = (response.sentiment - sender.currentSentiment) * damping;
    senderSentimentDelta = Math.round(Math.max(-0.5, Math.min(0.5, rawDelta)) * 100) / 100;
    const nextSenderSentiment = Math.round(Math.max(-1.0, Math.min(1.0, sender.currentSentiment + senderSentimentDelta)) * 100) / 100;
    postLlmWrites.push(
      prisma.agent.update({
        where: { id: sender.id },
        data: {
          currentSentiment: nextSenderSentiment,
          currentStance: response.opinionShifted ? response.stance : sender.currentStance,
        },
      })
    );
  }

  postLlmWrites.push(
    createAgentMemory({
      simulationId: simulation.id,
      agentId: sender.id,
      roundNumber,
      category: 'EPISODIC',
      memoryType: 'INTERACTION',
      content: `Round ${roundNumber} (${interaction.topic}): "${response.supportingArgument}"`,
      salience: 0.55,
      topic: interaction.topic,
      counterpartAgentId: recipient?.id,
      sentimentShift: senderSentimentDelta,
    })
  );

  // 6. Persist memories, sender update, and Interaction concurrently in PostgreSQL
  const interactionPromise = prisma.interaction.create({
    data: {
      simulationId: simulation.id,
      roundId,
      senderId: sender.id,
      recipientId: recipient?.id,
      interactionType: interaction.interactionType,
      content: `${response.message}\n\n[Argument]: ${response.supportingArgument}\n[Evidence]: ${response.evidenceOrObjection}`,
      decisionRationale: response.decisionRationale,
      senderSentimentDelta,
      recipientSentimentDelta,
    },
  });

  const [, savedInteraction] = await Promise.all([
    Promise.all(postLlmWrites),
    interactionPromise,
  ]);

  return {
    interaction: savedInteraction,
    response,
    recipientSentimentDelta,
  };
}

/**
 * Computes round-level analytics and consensus metrics across all agents.
 */
function computeRoundAnalytics(
  roundNumber: number,
  agents: Array<{ currentSentiment: number; currentStance: string }>,
  interactionsCount: number,
  topicsDiscussed: string[]
): RoundAnalytics {
  const n = agents.length;
  if (n === 0) {
    return {
      roundNumber,
      participatingAgentsCount: 0,
      interactionsCount: 0,
      averageSentiment: 0,
      sentimentStdDev: 0,
      supportivePercentage: 0,
      neutralPercentage: 0,
      opposedPercentage: 0,
      consensusIndex: 0,
      frictionPoints: [],
    };
  }

  const sentiments = agents.map((a) => a.currentSentiment);
  const avg = sentiments.reduce((acc, v) => acc + v, 0) / n;
  const variance = sentiments.reduce((acc, v) => acc + Math.pow(v - avg, 2), 0) / n;
  const stdDev = Math.sqrt(variance);

  let supportive = 0;
  let neutral = 0;
  let opposed = 0;

  for (const s of sentiments) {
    if (s >= 0.20) supportive++;
    else if (s <= -0.20) opposed++;
    else neutral++;
  }

  // Consensus index: 1.0 = perfect consensus, 0.0 = extreme polarization (stdDev >= 1.0)
  const consensusIndex = Math.max(0.0, Math.min(1.0, 1.0 - stdDev));

  // Friction points
  const topicCounts = new Map<string, number>();
  for (const t of topicsDiscussed) {
    topicCounts.set(t, (topicCounts.get(t) || 0) + 1);
  }

  const frictionPoints = Array.from(topicCounts.entries())
    .slice(0, 3)
    .map(([topic, count]) => ({
      topic,
      disputeCount: count,
      opposingStances: ['SUPPORTIVE', 'OPPOSED'],
    }));

  return {
    roundNumber,
    participatingAgentsCount: n,
    interactionsCount,
    averageSentiment: Math.round(avg * 100) / 100,
    sentimentStdDev: Math.round(stdDev * 100) / 100,
    supportivePercentage: Math.round((supportive / n) * 100),
    neutralPercentage: Math.round((neutral / n) * 100),
    opposedPercentage: Math.round((opposed / n) * 100),
    consensusIndex: Math.round(consensusIndex * 100) / 100,
    frictionPoints,
  };
}

/**
 * Executes a single round of the simulation.
 * Manages interaction scheduling, agent deliberations, snapshot persistence, and round completion.
 */
export async function executeSimulationRound(params: {
  simulationId: string;
  roundNumber: number;
  config?: Partial<SimulationExecutionConfig>;
  costTracker: SimulationCostTracker;
}): Promise<RoundAnalytics> {
  const { simulationId, roundNumber, costTracker } = params;
  const config = {
    simulationId,
    dryRun: false,
    seed: 42,
    concurrencyLimit: 5,
    ...(params.config || {}),
  };

  // 1. Fetch simulation record
  const simulation = await prisma.simulation.findUnique({
    where: { id: simulationId },
  });
  if (!simulation) throw new Error(`Simulation ${simulationId} not found`);

  // Ensure round record exists
  const round = await prisma.simulationRound.upsert({
    where: {
      simulationId_roundNumber: {
        simulationId,
        roundNumber,
      },
    },
    update: { status: 'RUNNING' },
    create: {
      simulationId,
      roundNumber,
      status: 'RUNNING',
    },
  });

  // 2. Load all agents and relationships
  const dbAgents = await prisma.agent.findMany({ where: { simulationId } });
  const dbRelationships = await prisma.agentRelationship.findMany({ where: { simulationId } });

  const schedulerAgents: SchedulerAgent[] = dbAgents.map((a) => ({
    id: a.id,
    name: a.name,
    role: a.role,
    archetype: a.archetype,
    influenceScore: a.influenceScore,
    currentSentiment: a.currentSentiment,
    currentStance: a.currentStance,
    stubbornness: a.stubbornness,
    beliefs: JSON.parse(a.beliefs || '[]'),
  }));

  const schedulerRels: SchedulerRelationship[] = dbRelationships.map((r) => ({
    id: r.id,
    sourceAgentId: r.sourceAgentId,
    targetAgentId: r.targetAgentId,
    relationshipType: r.relationshipType,
    weight: r.weight,
    trustScore: r.trustScore,
    influenceStrength: r.influenceStrength,
    ideologicalSimilarity: r.ideologicalSimilarity,
    interactionFrequency: r.interactionFrequency,
  }));

  // Fetch recent interaction history to balance participation
  const pastInteractions = await prisma.interaction.findMany({
    where: { simulationId },
    select: { senderId: true, recipientId: true },
    take: 100,
  });

  const interactionHistory = pastInteractions.map((i) => ({
    senderId: i.senderId,
    recipientId: i.recipientId,
    roundNumber: roundNumber - 1,
  }));

  // 3. Schedule interactions for this round
  const scheduledInteractions = scheduleRoundInteractions(schedulerAgents, schedulerRels, interactionHistory, {
    roundNumber,
    totalRounds: simulation.totalRounds,
    domain: simulation.domain,
    scenarioPrompt: simulation.scenarioPrompt,
    seed: config.seed,
    targetInteractionCount: config.targetInteractionsPerRound,
  });

  // Fetch previous-round context so Round 2 & Round 3 directly build on prior rounds
  let previousRoundContext = '';
  const prevByAgentId = new Map<string, string>();
  if (roundNumber > 1) {
    const prevRound = await prisma.simulationRound.findUnique({
      where: { simulationId_roundNumber: { simulationId, roundNumber: roundNumber - 1 } },
      include: { interactions: { take: 30, orderBy: { createdAt: 'asc' } } },
    });
    if (prevRound?.interactions?.length) {
      const nameById = new Map(dbAgents.map((a) => [a.id, a.name]));
      const digestLines: string[] = [];
      for (const prev of prevRound.interactions) {
        const snippet = prev.content.split('\n')[0].slice(0, 180);
        if (!prevByAgentId.has(prev.senderId)) {
          prevByAgentId.set(prev.senderId, snippet);
        }
        if (digestLines.length < 6) {
          digestLines.push(`- ${nameById.get(prev.senderId) || 'Peer'}: "${snippet}"`);
        }
      }
      previousRoundContext = digestLines.join('\n');
    }
  }

  // Deduplicate against any interactions already persisted in this round (prevents duplicate interactions on retry/resume)
  const existingRoundInteractions = await prisma.interaction.findMany({
    where: { roundId: round.id },
    select: { senderId: true, recipientId: true, interactionType: true },
  });
  const existingKeys = new Set(
    existingRoundInteractions.map(
      (i) => `${i.senderId}|${i.recipientId ?? ''}|${i.interactionType}`
    )
  );
  const pendingInteractions = scheduledInteractions
    .filter(
      (inter) =>
        !existingKeys.has(
          `${inter.senderId}|${inter.recipientId ?? ''}|${inter.interactionType}`
        )
    )
    .map((inter) => ({
      ...inter,
      previousArgument:
        inter.previousArgument ||
        (inter.recipientId ? prevByAgentId.get(inter.recipientId) : undefined),
    }));

  // 4. Execute scheduled interactions under bounded concurrency with per-agent fault tolerance
  let failedCount = 0;
  let fatalError: Error | null = null;
  const tasks = pendingInteractions.map((interaction) => async () => {
    try {
      return await executeInteraction({
        interaction,
        simulation: {
          id: simulation.id,
          scenarioPrompt: simulation.scenarioPrompt,
          domain: simulation.domain,
          totalRounds: simulation.totalRounds,
        },
        roundId: round.id,
        roundNumber,
        costTracker,
        dryRun: config.dryRun ?? false,
        previousRoundContext,
      });
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      const msg = e.message.toLowerCase();
      if (
        msg.includes('quota exhausted') ||
        msg.includes('api_key is required') ||
        msg.includes('invalid_api_key')
      ) {
        fatalError = e;
        throw e;
      }
      failedCount++;
      console.warn(`[simulation-engine] Individual interaction failed in round ${roundNumber}: ${e.message}`);
      return null;
    }
  });

  const concurrencyLimit = config.concurrencyLimit ?? (Number(process.env.SIMULATION_CONCURRENCY) || 10);
  const rawResults = await runWithConcurrency(tasks, concurrencyLimit);
  if (fatalError) throw fatalError;
  const interactionResults = rawResults.filter((r): r is NonNullable<typeof r> => r !== null);
  if (pendingInteractions.length > 0 && (interactionResults.length === 0 || failedCount > Math.ceil(pendingInteractions.length * 0.3))) {
    throw new Error(`Round ${roundNumber} failed: ${failedCount}/${pendingInteractions.length} agent interactions failed.`);
  }

  // 5. Capture snapshots for all agents at the end of the round (bulk insert when fresh, concurrent upsert on retry)
  const updatedAgents = await prisma.agent.findMany({ where: { simulationId } });
  const existingSnapshotCount = await prisma.agentSnapshot.count({ where: { roundId: round.id } });

  if (existingSnapshotCount === 0 && updatedAgents.length > 0) {
    await prisma.agentSnapshot.createMany({
      data: updatedAgents.map((agent) => ({
        simulationId,
        roundId: round.id,
        agentId: agent.id,
        sentimentScore: agent.currentSentiment,
        opinionSummary: `Round ${roundNumber} stance: ${agent.currentStance} (sentiment ${agent.currentSentiment.toFixed(2)}).`,
        decisionRationale: `Maintains stance aligned with role as ${agent.role} (stubbornness ${agent.stubbornness.toFixed(2)}).`,
        stateMetrics: JSON.stringify({ round: roundNumber, stubbornness: agent.stubbornness }),
      })),
      skipDuplicates: true,
    });
  } else {
    await Promise.all(
      updatedAgents.map((agent) => {
        const summary = `Round ${roundNumber} stance: ${agent.currentStance} (sentiment ${agent.currentSentiment.toFixed(2)}).`;
        const rationale = `Maintains stance aligned with role as ${agent.role} (stubbornness ${agent.stubbornness.toFixed(2)}).`;
        return prisma.agentSnapshot.upsert({
          where: {
            roundId_agentId: {
              roundId: round.id,
              agentId: agent.id,
            },
          },
          update: {
            sentimentScore: agent.currentSentiment,
            opinionSummary: summary,
            decisionRationale: rationale,
            stateMetrics: JSON.stringify({ round: roundNumber, stubbornness: agent.stubbornness }),
          },
          create: {
            simulationId,
            roundId: round.id,
            agentId: agent.id,
            sentimentScore: agent.currentSentiment,
            opinionSummary: summary,
            decisionRationale: rationale,
            stateMetrics: JSON.stringify({ round: roundNumber, stubbornness: agent.stubbornness }),
          },
        });
      })
    );
  }

  // 6. Complete the round
  await prisma.simulationRound.update({
    where: { id: round.id },
    data: {
      status: 'COMPLETED',
      completedAt: new Date(),
    },
  });

  await prisma.simulation.update({
    where: { id: simulationId },
    data: { currentRound: roundNumber },
  });

  // 7. Calculate round analytics
  const topicsDiscussed = scheduledInteractions.map((i) => i.topic);
  return computeRoundAnalytics(roundNumber, updatedAgents, interactionResults.length, topicsDiscussed);
}

/**
 * Central Orchestrator: runs a multi-round simulation from its current round to completion.
 * Supports start, pause, resume, idempotent execution, and cost tracking.
 */
export async function runSimulationOrchestrator(
  config: SimulationExecutionConfig
): Promise<{
  simulationId: string;
  status: string;
  currentRound: number;
  totalRounds: number;
  costTracker: SimulationCostTracker;
  analytics: RoundAnalytics[];
}> {
  const { simulationId } = config;

  // 1. Fetch simulation and user's custom LLM preference (if enabled & verified)
  const simulation = await prisma.simulation.findUnique({
    where: { id: simulationId },
    include: { agents: true, relationships: true },
  });
  if (!simulation) throw new Error(`Simulation ${simulationId} not found`);

  const userLlm = await getUserLlmConfig(simulation.userId);
  const activeUserLlm = userLlm?.enabled && userLlm.verified ? userLlm : null;

  return runWithUserLlm(activeUserLlm, async () => {
    const hasGeminiKey = hasLlmApiKey();
    if (!config.dryRun && !hasGeminiKey) {
      throw new Error(
        'An LLM provider is required for live AI simulation. Configure your own LLM in Settings or set GROQ_API_KEY / NVIDIA_API_KEY on the server.'
      );
    }

  // Enforce Beta (15 agents, 2 rounds) vs Custom User LLM (100 agents, 3 rounds) limits
  const maxAllowedAgents = activeUserLlm ? 100 : 15;
  const maxAllowedRounds = activeUserLlm ? 3 : 2;
  if (!config.dryRun && (simulation.agentCount > maxAllowedAgents || simulation.totalRounds > maxAllowedRounds)) {
    throw new Error(
      activeUserLlm
        ? `Custom LLM limit exceeded: received ${simulation.agentCount} agents and ${simulation.totalRounds} rounds (maximum allowed: 100 agents, 3 rounds).`
        : `Beta limit exceeded: received ${simulation.agentCount} agents and ${simulation.totalRounds} rounds (maximum allowed in Beta: 15 agents, 2 rounds). Connect your own LLM in Settings to unlock up to 100 agents and 3 rounds.`
    );
  }

  const costTracker: SimulationCostTracker = {
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalApiCalls: 0,
    totalCostUSD: 0,
  };

  // 2. Ensure agent cohort exists (Module 1 integration)
  if (simulation.agents.length === 0) {
    await prisma.simulation.update({
      where: { id: simulationId },
      data: { status: 'GENERATING_NETWORK' },
    });

    await generateAgentCohort({
      simulationId,
      agentCount: simulation.agentCount,
      scenarioPrompt: simulation.scenarioPrompt,
      domain: simulation.domain,
      useLiveLlm: !config.dryRun && hasGeminiKey,
    });
  }

  // 3. Ensure social network exists (Module 2 integration)
  const agentCount = await prisma.agent.count({ where: { simulationId } });
  const edgeCount = await prisma.agentRelationship.count({ where: { simulationId } });

  if (edgeCount === 0 && agentCount > 0) {
    await prisma.simulation.update({
      where: { id: simulationId },
      data: { status: 'GENERATING_NETWORK' },
    });

    await generateSocialNetwork({
      simulationId,
      seed: config.seed,
    });
  }

  // 4. Update status to RUNNING
  await prisma.simulation.update({
    where: { id: simulationId },
    data: { status: 'RUNNING' },
  });

  const totalRounds = config.maxRounds || simulation.totalRounds;
  const startRound = simulation.currentRound + 1;
  const analyticsHistory: RoundAnalytics[] = [];

  // 5. Execute rounds sequentially
  for (let r = startRound; r <= totalRounds; r++) {
    // Check if simulation was paused out-of-band by user API call
    const currentSimState = await prisma.simulation.findUnique({
      where: { id: simulationId },
      select: { status: true },
    });

    if (currentSimState?.status === 'PAUSED') {
      return {
        simulationId,
        status: 'PAUSED',
        currentRound: r - 1,
        totalRounds,
        costTracker,
        analytics: analyticsHistory,
      };
    }

    const roundAnalytics = await executeSimulationRound({
      simulationId,
      roundNumber: r,
      config,
      costTracker,
    });

    analyticsHistory.push(roundAnalytics);
  }

  // 6. Generate intelligence report and persist to SimulationResult table
  try {
    await generateIntelligenceReport(simulationId, {
      useLiveLlm: !config.dryRun && hasLlmApiKey(),
    });
  } catch (err) {
    console.error(`[simulation-engine] Error generating intelligence report for ${simulationId}:`, err);
    try {
      await generateIntelligenceReport(simulationId, { useLiveLlm: false });
    } catch (fallbackErr) {
      console.error(`[simulation-engine] Fallback report generation also failed for ${simulationId}:`, fallbackErr);
    }
  }

  // 7. Mark simulation as COMPLETED upon finishing all rounds
  await prisma.simulation.update({
    where: { id: simulationId },
    data: { status: 'COMPLETED' },
  });

  return {
    simulationId,
    status: 'COMPLETED',
    currentRound: totalRounds,
    totalRounds,
    costTracker,
    analytics: analyticsHistory,
  };
  });
}

/**
 * Pauses an in-flight simulation cleanly at round boundaries.
 */
export async function pauseSimulation(simulationId: string): Promise<boolean> {
  const sim = await prisma.simulation.findUnique({ where: { id: simulationId } });
  if (!sim || sim.status !== 'RUNNING') return false;

  await prisma.simulation.update({
    where: { id: simulationId },
    data: { status: 'PAUSED' },
  });
  return true;
}

/**
 * Resumes a paused simulation from its last completed round.
 */
export async function resumeSimulation(
  simulationId: string,
  configOverrides?: Partial<SimulationExecutionConfig>
) {
  const sim = await prisma.simulation.findUnique({ where: { id: simulationId } });
  if (!sim) throw new Error(`Simulation ${simulationId} not found`);
  if (sim.status !== 'PAUSED' && sim.status !== 'READY') {
    throw new Error(`Cannot resume simulation in status ${sim.status}`);
  }

  return runSimulationOrchestrator({
    simulationId,
    dryRun: configOverrides?.dryRun ?? true,
    concurrencyLimit: configOverrides?.concurrencyLimit ?? 5,
    seed: configOverrides?.seed,
  });
}
