import { NextRequest, NextResponse } from 'next/server';
import { getSiteUrl } from '@/lib/seo';

const PAGE_MARKDOWN: Record<string, string> = {
  '/': `# Scenara — AI Multi-Agent Market & Startup Simulation Platform

> **Before You Build It, Test It.**

Test your startup idea, pricing, or product strategy before you build it. Scenara generates 15 to 100 diverse AI personas that debate across multiple deliberation rounds to surface risks, objections, consensus vs. polarization, and evidence-backed market intelligence.

## Key Capabilities
- **Synthetic Society Generation**: Distinct personas with unique demographics, psychometrics, budgets, risk tolerance, and initial stances.
- **Multi-Round Deliberation**: Personas interact, challenge assumptions, and update beliefs only when persuaded by counter-arguments.
- **Evidence-Backed Intelligence Reports**: Stance distributions (\`Supportive >= +0.20\`, \`Neutral\`, \`Opposed <= -0.20\`), consensus vs. polarization, strict core-stance mind-changer tracking, categorized objections with traceable quotes, and domain-specific business model analysis.
- **Automated Consistency Auditing**: Verifies that percentages, agent counts, cluster totals, persona identities, and executive summaries match underlying simulation records.
- **Bring Your Own LLM (BYO-LLM)**: OpenAI-compatible (including Groq/OpenRouter), Anthropic, and Google Gemini APIs with AES-256-GCM encrypted key storage.

## Pricing & Limits
- **First Idea Simulation**: Free (\`$0\`)
- **Additional Idea Passes**: \`$5 USD\` flat per idea (no subscription required; automatic refund if a simulation fails).
- **Beta Default Tier**: Up to \`15\` agents and \`2\` rounds.
- **Custom BYO-LLM Tier**: Up to \`100\` agents and \`3\` rounds.

## Discovery & Documentation
- API Catalog: \`/.well-known/api-catalog\`
- Full LLM Guide: \`/llms.txt\`
- Register: \`/register\`
- Log In: \`/login\`
`,
  '/login': `# Log In to Scenara

Sign in to access your multi-agent market simulations, reports, and Idea Passes.
- Email & password login: \`POST /api/auth/login\`
- Google OAuth sign-in: \`GET /api/auth/google\`
`,
  '/register': `# Create a Scenara Account

Start simulating your first startup idea for free (\`$0\`). Additional idea passes are \`$5 USD\` each.
- Email & password registration: \`POST /api/auth/register\`
- Google OAuth sign-up: \`GET /api/auth/google\`
`,
  '/privacy': `# Scenara Privacy Policy

Scenara stores account credentials securely (bcrypt password hashes, HttpOnly JWT cookies) and encrypts user-supplied BYO-LLM API keys with AES-256-GCM. Contact: hello@scenara.ai.
`,
  '/terms': `# Scenara Terms of Service

Scenara provides synthetic multi-agent simulations for research and decision support. Synthetic persona alignment does not constitute real-world market validation. Contact: hello@scenara.ai.
`,
};

export async function GET(req: NextRequest) {
  const pathParam = req.nextUrl.searchParams.get('path') || '/';
  const normalizedPath = pathParam === '/' ? '/' : pathParam.replace(/\/+$/, '');
  const siteUrl = req.nextUrl.origin || getSiteUrl();

  const markdown =
    PAGE_MARKDOWN[normalizedPath] ||
    `${PAGE_MARKDOWN['/']}\n---\nCanonical URL: ${siteUrl}${normalizedPath}\n`;

  // Approximate token count (~4 chars per token)
  const approxTokens = Math.max(1, Math.ceil(markdown.length / 4));

  return new NextResponse(markdown, {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'x-markdown-tokens': String(approxTokens),
      Vary: 'Accept',
      Link: '</.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json", </llms.txt>; rel="service-doc"; type="text/markdown"',
      'Cache-Control': 'public, max-age=300',
    },
  });
}
