/**
 * API client for Scenara.
 * Uses secure, HttpOnly same-origin session cookies for authentication.
 * No JWTs are stored in localStorage or document.cookie.
 */

// Clean up any legacy tokens stored in localStorage from previous sessions
if (typeof window !== 'undefined') {
  try {
    localStorage.removeItem('scenara_token');
  } catch {}
}

/**
 * Initiates server-side logout to clear the HttpOnly session cookie.
 */
export async function apiLogout(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
  } catch (err) {
    console.warn('Logout API error:', err);
  }
}

let inFlightMeRequest: Promise<unknown> | null = null;

/**
 * Standard fetch wrapper that automatically forwards credentials (HttpOnly cookies).
 * Deduplicates concurrent GET /api/auth/me calls across Sidebar and page mounts.
 */
export async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const isGetMe = endpoint === '/api/auth/me' && (!options.method || options.method.toUpperCase() === 'GET');
  if (isGetMe && inFlightMeRequest) {
    return inFlightMeRequest as Promise<T>;
  }

  const run = async (): Promise<T> => {
    const headers = new Headers(options.headers || {});

    if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(endpoint, {
      ...options,
      headers,
      credentials: options.credentials || 'same-origin',
    });

    if (!res.ok) {
      let errorMsg = `Request failed (${res.status})`;
      try {
        const errorJson = await res.json();
        errorMsg = errorJson.error || errorJson.message || errorMsg;
      } catch {
        // Non-json error
      }

      const err = new Error(errorMsg) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    return res.json();
  };

  if (isGetMe) {
    inFlightMeRequest = run().finally(() => {
      inFlightMeRequest = null;
    });
    return inFlightMeRequest as Promise<T>;
  }

  return run();
}

/**
 * Subscribes to real-time Server-Sent Events for a simulation.
 * Uses secure HttpOnly cookie credentials (no JWT in URL query parameters).
 */
export interface SimulationSSEUpdate {
  status: string;
  currentRound: number;
  totalRounds: number;
  activeRoundNumber?: number;
  agentsInitialized?: number;
  targetAgents?: number;
  interactionsCompleted?: number;
  totalInteractionsExpected?: number;
  totalInteractions?: number;
  phase?: string;
  jobStatus: string | null;
  lastError: string | null;
}

export function subscribeToSimulationSSE(
  simulationId: string,
  callbacks: {
    onConnected?: (data: { simulationId: string; status: string; currentRound: number; totalRounds?: number; agentsInitialized?: number; targetAgents?: number }) => void;
    onUpdate?: (data: SimulationSSEUpdate) => void;
    onDone?: (data: { status: string; simulationId: string }) => void;
    onError?: (error: string) => void;
  }
): () => void {
  // Pure HttpOnly cookie credentials - NO token in URL
  const url = `/api/simulations/${simulationId}/stream`;
  const eventSource = new EventSource(url, { withCredentials: true });

  eventSource.addEventListener('connected', (e) => {
    try {
      callbacks.onConnected?.(JSON.parse(e.data));
    } catch {}
  });

  eventSource.addEventListener('update', (e) => {
    try {
      callbacks.onUpdate?.(JSON.parse(e.data));
    } catch {}
  });

  eventSource.addEventListener('done', (e) => {
    try {
      callbacks.onDone?.(JSON.parse(e.data));
    } catch {}
  });

  eventSource.addEventListener('error', () => {
    callbacks.onError?.('SSE connection error');
  });

  return () => {
    eventSource.close();
  };
}

