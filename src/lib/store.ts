import { create } from 'zustand';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  plan: string;
  freeIdeasRemaining: number;
  paidPassesAvailable: number;
  usedIdeasCount: number;
  canSimulate: boolean;
  hasCustomLlm?: boolean;
  maxAgents?: number;
  maxRounds?: number;
}

export interface SelectedAgent {
  id: string;
  name: string;
  role: string;
  archetype: string;
  avatarSeed: string;
  demographics: {
    age?: number;
    location?: string;
    education?: string;
    occupation?: string;
    incomeBracket?: string;
  };
  psychometrics: {
    openness?: number;
    conscientiousness?: number;
    extraversion?: number;
    agreeableness?: number;
    neuroticism?: number;
    riskTolerance?: number;
  };
  beliefs: string[];
  motivations: string[];
  goals: string[];
  baselineSentiment: number;
  currentSentiment: number;
  currentStance: string;
  stubbornness: number;
  influenceScore: number;
  connectionCount?: number;
  memories?: Array<{
    id: string;
    roundNumber: number;
    category: string;
    content: string;
    topic?: string;
    sentimentShift?: number;
  }>;
  interactions?: Array<{
    id: string;
    roundNumber: number;
    interactionType: string;
    content: string;
    decisionRationale: string;
    sentimentDelta?: number;
    targetAgentName?: string;
  }>;
}

export interface SimulationSummary {
  id: string;
  title: string;
  domain: string;
  agentCount: number;
  totalRounds: number;
  currentRound: number;
  status: string;
  createdAt: string;
}

interface AppState {
  user: UserProfile | null;
  activeSimulationId: string | null;
  inspectingAgent: SelectedAgent | null;
  simulationsCache: SimulationSummary[] | null;
  setUser: (user: UserProfile | null) => void;
  setActiveSimulationId: (id: string | null) => void;
  setInspectingAgent: (agent: SelectedAgent | null) => void;
  setSimulationsCache: (sims: SimulationSummary[] | null) => void;
  logout: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  user: null,
  activeSimulationId: null,
  inspectingAgent: null,
  simulationsCache: null,
  setUser: (user) => set({ user }),
  setActiveSimulationId: (activeSimulationId) => set({ activeSimulationId }),
  setInspectingAgent: (inspectingAgent) => set({ inspectingAgent }),
  setSimulationsCache: (simulationsCache) => set({ simulationsCache }),
  logout: () => {
    set({ user: null, inspectingAgent: null, simulationsCache: null });
  },
}));

