import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import type {
  AiAgreementRatio,
  AiBrainConfig,
  AiConsensusStatus,
  AiModelDiscoveryResult,
  AiProviderDescriptor,
  AiProviderId,
  AiProviderTestResult,
  AiVoteRecord,
  StrategyParams,
} from '../types/trading';
import { validateFormula } from '../lib/formulaEngine.js';

export const AI_PROVIDER_IDS = [
  'free-quant',
  'gemini',
  'openrouter',
  'openai',
  'anthropic',
  'deepseek',
  'qwen',
  'xai',
  'groq',
  'mistral',
  'custom',
] as const;

export const AI_BRAIN_CONFIG_SCHEMA = z.object({
  mode: z.enum(['single', 'consensus']).default('single'),
  primaryProviderId: z.enum(AI_PROVIDER_IDS).default('gemini'),
  enabledPanelIds: z.array(z.enum(AI_PROVIDER_IDS)).max(11).default(['gemini']),
  modelOverrides: z.record(z.string(), z.string().max(120)).optional().default({}),
  quorumRule: z.enum(['majority', 'unanimous', 'min_two']).default('majority'),
  timeoutMs: z.number().int().min(5000).max(45000).default(18000),
  tieBreaker: z.enum(['stand_aside', 'primary']).default('stand_aside'),
});

const STRATEGY_PARAMS_ZOD = z.object({
  emaFast: z.coerce.number().finite(),
  emaSlow: z.coerce.number().finite(),
  rsiPeriod: z.coerce.number().finite(),
  rsiOversold: z.coerce.number().finite(),
  rsiOverbought: z.coerce.number().finite(),
  atrStopMult: z.coerce.number().finite(),
  atrTargetMult: z.coerce.number().finite(),
  volumeImbalanceMin: z.coerce.number().finite(),
  maxSpreadBps: z.coerce.number().finite(),
  cooldownBars: z.coerce.number().finite(),
});

const SIGNAL_OUTPUT_SCHEMA = z.object({
  stance: z.enum(['Execute Long', 'Execute Short', 'Stand Aside']),
  summary: z.string().min(1).max(600),
  invalidationNote: z.string().min(1).max(400),
});

const REFLECT_OUTPUT_SCHEMA = z.object({
  regime: z.string().min(1).max(80),
  diagnosis: z.string().min(1).max(1600),
  keyFindings: z.array(z.string().min(1).max(380)).min(1).max(6),
  riskAdjustment: z.string().min(1).max(500),
  proposedParams: STRATEGY_PARAMS_ZOD,
  expectedImpact: z.string().min(1).max(500),
  confidence: z.coerce.number().finite().min(0.05).max(0.99).default(0.65),
});

const OPTIMIZE_OUTPUT_SCHEMA = z.object({
  rationale: z.string().min(1).max(1400),
  expectedImpact: z.string().min(1).max(600),
  warnings: z.array(z.string().min(1).max(300)).max(5).default([]),
  proposedParams: STRATEGY_PARAMS_ZOD,
});

const TEST_OUTPUT_SCHEMA = z.object({
  ok: z.boolean().optional().default(true),
  note: z.string().max(120).optional().default('ready'),
});

const INDICATOR_FORMULA_SCHEMA = z.object({
  name: z.string().min(1).max(60),
  shortCode: z.string().min(1).max(12),
  expression: z.string().min(1).max(300),
  placement: z.enum(['overlay', 'subpane']).default('subpane'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default('#38BDF8'),
  entryRule: z.string().max(180).optional().default(''),
  exitRule: z.string().max(180).optional().default(''),
  description: z.string().max(300).optional().default(''),
});

const CONFLUENCE_OUTPUT_SCHEMA = z.object({
  stance: z.enum(['Execute Long', 'Execute Short', 'Stand Aside']),
  summary: z.string().min(1).max(700),
  trapWarning: z.string().max(400).optional().default('No major trap flagged.'),
});

interface ProviderSpec extends Omit<AiProviderDescriptor, 'configured' | 'urlConfigured' | 'urlIssue'> {
  baseUrl?: string;
}

const PROVIDER_SPECS: ProviderSpec[] = [
  {
    id: 'free-quant',
    name: 'Strata Quant Engine',
    vendor: 'Built-in Local',
    protocol: 'builtin-free',
    secretEnvVars: [],
    isFree: true,
    requiresKey: false,
    supportsDiscovery: false,
    tierNote: 'Free · No Key',
    defaultModel: 'strata-quant-v2',
    suggestedModels: [
      'strata-quant-v2',
      'strata-quant-conservative',
      'strata-quant-aggressive',
    ],
    freeModels: [
      'strata-quant-v2',
      'strata-quant-conservative',
      'strata-quant-aggressive',
    ],
    note: 'Deterministic quantitative rule engine running locally on the server. Zero API key needed — ideal as a free always-on brain or consensus vote (not a remote LLM).',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    vendor: 'Google',
    protocol: 'gemini',
    secretEnvVars: ['GEMINI_API_KEY'],
    tierNote: 'Free tier + Paid',
    supportsDiscovery: false,
    defaultModel: 'gemini-helium',
    suggestedModels: [
      'gemini-helium',
      'gemini-4-hydrogen',
      'gemini-3.5-flash-lite',
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-4-argon',
    ],
    freeModels: ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
    note: 'Pre-attached via Google GenAI Interactions API. Default gemini-helium is free-tier ready; gemini-4-neon, carbon, and argon require a paid API key.',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    vendor: 'OpenRouter',
    protocol: 'openai-compatible',
    secretEnvVars: ['OPENROUTER_API_KEY'],
    baseUrl: 'https://openrouter.ai/api/v1',
    tierNote: 'Free router + Paid',
    supportsDiscovery: true,
    defaultModel: 'openrouter/free',
    suggestedModels: [
      'openrouter/free',
      'openai/gpt-6.2-sol',
      'anthropic/claude-sonnet-5-6',
      'deepseek/deepseek-v4-pro',
      'qwen/qwen3.8-max',
      'x-ai/grok-4.7',
      'google/gemini-helium',
    ],
    freeModels: ['openrouter/free'],
    note: 'openrouter/free auto-routes to rotating free models (free key needs no credit card). Fetch latest works even without a key.',
  },
  {
    id: 'openai',
    name: 'ChatGPT / OpenAI',
    vendor: 'OpenAI',
    protocol: 'openai-compatible',
    secretEnvVars: ['OPENAI_API_KEY'],
    baseUrl: 'https://api.openai.com/v1',
    supportsDiscovery: true,
    defaultModel: 'gpt-6.2-sol',
    suggestedModels: [
      'gpt-6.2-sol',
      'gpt-6.3-astra',
      'gpt-6.1-terra',
      'gpt-6-luna',
    ],
    note: 'Direct OpenAI Chat Completions API. Click Fetch latest to pull newly released models for your key.',
  },
  {
    id: 'anthropic',
    name: 'Claude',
    vendor: 'Anthropic',
    protocol: 'anthropic',
    secretEnvVars: ['ANTHROPIC_API_KEY'],
    baseUrl: 'https://api.anthropic.com/v1',
    supportsDiscovery: true,
    defaultModel: 'claude-sonnet-5-6',
    suggestedModels: [
      'claude-sonnet-5-6',
      'claude-opus-5-6',
      'claude-fable-5-2',
      'claude-haiku-5-5',
    ],
    note: 'Direct Anthropic Messages API with live /v1/models discovery when configured.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    vendor: 'DeepSeek',
    protocol: 'openai-compatible',
    secretEnvVars: ['DEEPSEEK_API_KEY'],
    baseUrl: 'https://api.deepseek.com/v1',
    supportsDiscovery: true,
    defaultModel: 'deepseek-flash',
    suggestedModels: ['deepseek-flash', 'deepseek-v4-pro'],
    note: 'Direct DeepSeek OpenAI-compatible API (V4.1 Flash and V4 Pro).',
  },
  {
    id: 'qwen',
    name: 'Qwen',
    vendor: 'Alibaba DashScope',
    protocol: 'openai-compatible',
    secretEnvVars: ['DASHSCOPE_API_KEY', 'QWEN_API_KEY'],
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    supportsDiscovery: true,
    defaultModel: 'qwen3.8-max',
    suggestedModels: ['qwen3.8-max', 'qwen3.8-flash', 'qwen3.7-plus'],
    note: 'Accepts either DASHSCOPE_API_KEY or QWEN_API_KEY.',
  },
  {
    id: 'xai',
    name: 'Grok',
    vendor: 'xAI',
    protocol: 'openai-compatible',
    secretEnvVars: ['XAI_API_KEY'],
    baseUrl: 'https://api.x.ai/v1',
    supportsDiscovery: true,
    defaultModel: 'grok-4.7',
    suggestedModels: ['grok-4.7', 'grok-4.20-reasoning'],
    note: 'Direct xAI Grok OpenAI-compatible endpoint.',
  },
  {
    id: 'groq',
    name: 'Groq',
    vendor: 'Groq',
    protocol: 'openai-compatible',
    secretEnvVars: ['GROQ_API_KEY'],
    baseUrl: 'https://api.groq.com/openai/v1',
    tierNote: 'Free tier',
    supportsDiscovery: true,
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile'],
    note: 'Free developer tier with ultra-low latency. Click Fetch latest to pull Groq active model slugs.',
  },
  {
    id: 'mistral',
    name: 'Mistral',
    vendor: 'Mistral AI',
    protocol: 'openai-compatible',
    secretEnvVars: ['MISTRAL_API_KEY'],
    baseUrl: 'https://api.mistral.ai/v1',
    tierNote: 'Free tier + Paid',
    supportsDiscovery: true,
    defaultModel: 'mistral-small-latest',
    suggestedModels: [
      'mistral-small-latest',
      'mistral-large-latest',
      'mistral-5-flash',
      'mistral-5-nano',
    ],
    note: 'Direct Mistral AI OpenAI-compatible API with live model discovery.',
  },
  {
    id: 'custom',
    name: 'Universal OpenAI-Compatible',
    vendor: 'Local / Custom',
    protocol: 'openai-compatible',
    secretEnvVars: ['CUSTOM_AI_API_KEY'],
    urlEnvVar: 'CUSTOM_AI_BASE_URL',
    requiresUrl: true,
    tierNote: 'Local Free / Any API',
    supportsDiscovery: true,
    defaultModel: process.env.CUSTOM_AI_MODEL?.trim() || 'llama3.3',
    suggestedModels: [
      ...(process.env.CUSTOM_AI_MODEL?.trim() ? [process.env.CUSTOM_AI_MODEL.trim()] : []),
      'llama3.3',
      'qwen3:14b',
      'deepseek-r1:14b',
    ],
    note: 'Works with free local Ollama or LM Studio, plus vLLM, Cerebras, Together, Fireworks, SiliconFlow, or any /chat/completions endpoint.',
  },
];

function getProviderApiKey(providerId: AiProviderId): string | null {
  const spec = PROVIDER_SPECS.find((p) => p.id === providerId);
  if (!spec) return null;
  for (const envName of spec.secretEnvVars) {
    const val = process.env[envName]?.trim();
    if (val) return val;
  }
  return null;
}

function isBlockedPrivateOrMetadataHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host.endsWith('.internal') ||
    host === '169.254.169.254' ||
    host.startsWith('169.254.') ||
    host === '0.0.0.0' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:')
  ) {
    return true;
  }
  // Block 172.16.0.0/12
  const m172 = /^172\.(\d{1,3})\./.exec(host);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function validateCustomBaseUrl(): { url: string | null; issue: string | null } {
  const raw = process.env.CUSTOM_AI_BASE_URL?.trim();
  if (!raw) {
    return { url: null, issue: 'Set CUSTOM_AI_BASE_URL in Settings > Secrets.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { url: null, issue: 'CUSTOM_AI_BASE_URL is not a valid URL.' };
  }
  const allowLocalHttp = process.env.CUSTOM_AI_ALLOW_LOCAL_HTTP?.trim() === 'true';
  const isLocal = isLoopbackHost(parsed.hostname);

  if (parsed.protocol === 'https:') {
    if (isBlockedPrivateOrMetadataHost(parsed.hostname) || (isLocal && !allowLocalHttp)) {
      return { url: null, issue: 'Endpoint host is blocked by network safety rules.' };
    }
  } else if (parsed.protocol === 'http:') {
    if (!allowLocalHttp || !isLocal) {
      return {
        url: null,
        issue: 'Use HTTPS, or set CUSTOM_AI_ALLOW_LOCAL_HTTP="true" for localhost endpoints.',
      };
    }
  } else {
    return { url: null, issue: 'Endpoint URL must start with https:// (or localhost http://).' };
  }

  const normalized = parsed.toString().replace(/\/+$/, '');
  return { url: normalized, issue: null };
}

export function getProviderDescriptors(): AiProviderDescriptor[] {
  return PROVIDER_SPECS.map((spec) => {
    if (spec.protocol === 'builtin-free') {
      return {
        id: spec.id,
        name: spec.name,
        vendor: spec.vendor,
        protocol: spec.protocol,
        secretEnvVars: [],
        defaultModel: spec.defaultModel,
        suggestedModels: spec.suggestedModels,
        freeModels: spec.freeModels,
        configured: true,
        isFree: true,
        requiresKey: false,
        supportsDiscovery: false,
        tierNote: spec.tierNote,
        note: spec.note,
      };
    }
    if (spec.id === 'custom') {
      const checked = validateCustomBaseUrl();
      const dynamicDefault = process.env.CUSTOM_AI_MODEL?.trim() || spec.defaultModel;
      return {
        id: spec.id,
        name: spec.name,
        vendor: spec.vendor,
        protocol: spec.protocol,
        secretEnvVars: spec.secretEnvVars,
        urlEnvVar: spec.urlEnvVar,
        defaultModel: dynamicDefault,
        suggestedModels: Array.from(new Set([dynamicDefault, ...spec.suggestedModels])),
        configured: Boolean(checked.url),
        requiresKey: false,
        supportsDiscovery: spec.supportsDiscovery,
        tierNote: spec.tierNote,
        requiresUrl: true,
        urlConfigured: Boolean(checked.url),
        urlIssue: checked.issue,
        note: spec.note,
      };
    }
    return {
      id: spec.id,
      name: spec.name,
      vendor: spec.vendor,
      protocol: spec.protocol,
      secretEnvVars: spec.secretEnvVars,
      defaultModel: spec.defaultModel,
      suggestedModels: spec.suggestedModels,
      freeModels: spec.freeModels,
      configured: Boolean(getProviderApiKey(spec.id)),
      requiresKey: true,
      supportsDiscovery: spec.supportsDiscovery,
      tierNote: spec.tierNote,
      note: spec.note,
    };
  });
}

function isNonChatModelId(id: string): boolean {
  return /(embed|whisper|tts|audio|moderation|dall-e|image|sora|veo|rerank|babbage|davinci|vision-preview)/i.test(id);
}

export async function discoverProviderModels(providerId: AiProviderId): Promise<AiModelDiscoveryResult> {
  const spec = PROVIDER_SPECS.find((p) => p.id === providerId);
  if (!spec) {
    return { ok: false, providerId, models: [], freeModels: [], source: 'unknown', error: 'Unknown provider.' };
  }
  if (spec.protocol === 'builtin-free') {
    return {
      ok: true,
      providerId,
      models: spec.suggestedModels,
      freeModels: spec.freeModels || spec.suggestedModels,
      source: 'builtin',
    };
  }
  if (spec.protocol === 'gemini') {
    return {
      ok: true,
      providerId,
      models: spec.suggestedModels,
      freeModels: spec.freeModels || [],
      source: 'curated',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    // OpenRouter exposes a public keyless /api/v1/models endpoint
    if (providerId === 'openrouter') {
      const apiKey = getProviderApiKey('openrouter');
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const res = await fetch('https://openrouter.ai/api/v1/models', { signal: controller.signal, headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        data?: Array<{ id?: string; pricing?: { prompt?: string; completion?: string } }>;
      };
      const items = (json.data || []).filter((m) => typeof m.id === 'string' && m.id.length > 0 && !isNonChatModelId(m.id));
      const freeIds: string[] = ['openrouter/free'];
      const paidIds: string[] = [];
      for (const m of items) {
        const id = m.id as string;
        if (id === 'openrouter/free') continue;
        const pPrompt = Number(m.pricing?.prompt ?? NaN);
        const pComp = Number(m.pricing?.completion ?? NaN);
        const isFree = id.endsWith(':free') || (pPrompt === 0 && pComp === 0);
        if (isFree) freeIds.push(id);
        else paidIds.push(id);
      }
      const uniqueFree = Array.from(new Set(freeIds)).slice(0, 60);
      const priorityPaid = spec.suggestedModels.filter((m) => m !== 'openrouter/free' && !uniqueFree.includes(m));
      const merged = Array.from(new Set([...uniqueFree, ...priorityPaid, ...paidIds.slice(0, 60)]));
      return {
        ok: true,
        providerId,
        models: merged,
        freeModels: uniqueFree,
        source: apiKey ? 'live-openrouter' : 'live-openrouter-public',
      };
    }

    // Anthropic live /v1/models discovery (requires key)
    if (spec.protocol === 'anthropic') {
      const apiKey = getProviderApiKey('anthropic');
      if (!apiKey) {
        return {
          ok: true,
          providerId,
          models: spec.suggestedModels,
          freeModels: [],
          source: 'curated-no-key',
        };
      }
      const res = await fetch(`${spec.baseUrl}/models`, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { data?: Array<{ id?: string }> };
      const liveIds = (json.data || [])
        .map((m) => m.id?.trim() || '')
        .filter((id) => id.length > 0 && !isNonChatModelId(id));
      const merged = Array.from(new Set([...spec.suggestedModels, ...liveIds])).slice(0, 80);
      return { ok: true, providerId, models: merged, freeModels: [], source: 'live-api' };
    }

    // OpenAI-compatible live /models discovery
    let baseUrl = spec.baseUrl || '';
    const apiKey = getProviderApiKey(providerId);
    if (providerId === 'custom') {
      const checked = validateCustomBaseUrl();
      if (!checked.url) {
        return {
          ok: true,
          providerId,
          models: spec.suggestedModels,
          freeModels: [],
          source: 'curated-no-url',
          error: checked.issue || undefined,
        };
      }
      baseUrl = checked.url.replace(/\/chat\/completions$/i, '');
    } else if (!apiKey) {
      return {
        ok: true,
        providerId,
        models: spec.suggestedModels,
        freeModels: spec.freeModels || [],
        source: 'curated-no-key',
      };
    }

    const endpoint = `${baseUrl.replace(/\/+$/, '')}/models`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const res = await fetch(endpoint, { signal: controller.signal, headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const liveIds = (json.data || [])
      .map((m) => m.id?.trim() || '')
      .filter((id) => id.length > 0 && !isNonChatModelId(id))
      .sort((a, b) => a.localeCompare(b));
    const merged = Array.from(new Set([...spec.suggestedModels, ...liveIds])).slice(0, 120);
    return {
      ok: true,
      providerId,
      models: merged,
      freeModels: spec.freeModels || [],
      source: 'live-api',
    };
  } catch (err) {
    return {
      ok: false,
      providerId,
      models: spec.suggestedModels,
      freeModels: spec.freeModels || [],
      source: 'curated-fallback',
      error: err instanceof Error ? err.message.slice(0, 140) : 'Live model fetch failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function clampStrategyParams(
  candidate: Partial<StrategyParams>,
  fallback: StrategyParams
): StrategyParams {
  const emaFast = Math.round(Math.min(40, Math.max(3, Number(candidate.emaFast ?? fallback.emaFast))));
  const emaSlow = Math.round(
    Math.min(180, Math.max(emaFast + 4, Number(candidate.emaSlow ?? fallback.emaSlow)))
  );
  const rsiPeriod = Math.round(
    Math.min(28, Math.max(5, Number(candidate.rsiPeriod ?? fallback.rsiPeriod)))
  );
  const rsiOversold = Math.round(
    Math.min(44, Math.max(12, Number(candidate.rsiOversold ?? fallback.rsiOversold)))
  );
  const rsiOverbought = Math.round(
    Math.min(88, Math.max(56, Number(candidate.rsiOverbought ?? fallback.rsiOverbought)))
  );
  const atrStopMult = Number(
    Math.min(4.5, Math.max(0.6, Number(candidate.atrStopMult ?? fallback.atrStopMult))).toFixed(2)
  );
  const atrTargetMult = Number(
    Math.min(
      7.5,
      Math.max(atrStopMult * 1.1, Number(candidate.atrTargetMult ?? fallback.atrTargetMult))
    ).toFixed(2)
  );
  const volumeImbalanceMin = Number(
    Math.min(
      3.5,
      Math.max(1.05, Number(candidate.volumeImbalanceMin ?? fallback.volumeImbalanceMin))
    ).toFixed(2)
  );
  const maxSpreadBps = Number(
    Math.min(35, Math.max(0.8, Number(candidate.maxSpreadBps ?? fallback.maxSpreadBps))).toFixed(1)
  );
  const cooldownBars = Math.round(
    Math.min(20, Math.max(0, Number(candidate.cooldownBars ?? fallback.cooldownBars)))
  );
  return {
    emaFast,
    emaSlow,
    rsiPeriod,
    rsiOversold,
    rsiOverbought,
    atrStopMult,
    atrTargetMult,
    volumeImbalanceMin,
    maxSpreadBps,
    cooldownBars,
  };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function computeMedianParams(list: StrategyParams[], fallback: StrategyParams): StrategyParams {
  if (list.length === 0) return fallback;
  if (list.length === 1) return clampStrategyParams(list[0], fallback);
  const candidate: StrategyParams = {
    emaFast: median(list.map((p) => p.emaFast)),
    emaSlow: median(list.map((p) => p.emaSlow)),
    rsiPeriod: median(list.map((p) => p.rsiPeriod)),
    rsiOversold: median(list.map((p) => p.rsiOversold)),
    rsiOverbought: median(list.map((p) => p.rsiOverbought)),
    atrStopMult: median(list.map((p) => p.atrStopMult)),
    atrTargetMult: median(list.map((p) => p.atrTargetMult)),
    volumeImbalanceMin: median(list.map((p) => p.volumeImbalanceMin)),
    maxSpreadBps: median(list.map((p) => p.maxSpreadBps)),
    cooldownBars: median(list.map((p) => p.cooldownBars)),
  };
  return clampStrategyParams(candidate, fallback);
}

function extractJsonObjectText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

function resolveModelId(providerId: AiProviderId, config?: Partial<AiBrainConfig>): string {
  const override = config?.modelOverrides?.[providerId]?.trim();
  if (override && override.length <= 120 && /^[a-zA-Z0-9._:/-]+$/.test(override)) {
    return override;
  }
  const spec = PROVIDER_SPECS.find((p) => p.id === providerId);
  if (providerId === 'custom' && process.env.CUSTOM_AI_MODEL?.trim()) {
    return process.env.CUSTOM_AI_MODEL.trim();
  }
  return spec?.defaultModel || 'gemini-helium';
}

function sanitizeProviderError(providerName: string, err: unknown): {
  status: 'error' | 'timeout';
  message: string;
} {
  if (err instanceof Error && (err.name === 'AbortError' || err.message.includes('aborted'))) {
    return { status: 'timeout', message: `${providerName} timed out before responding.` };
  }
  const raw = err instanceof Error ? err.message : String(err);
  if (/401|403|API_KEY_INVALID|PERMISSION_DENIED|invalid x-api-key/i.test(raw)) {
    return { status: 'error', message: `${providerName} rejected credentials. Check Settings > Secrets.` };
  }
  if (/429|RESOURCE_EXHAUSTED|rate limit/i.test(raw)) {
    return { status: 'error', message: `${providerName} rate limit reached. Retry shortly.` };
  }
  if (/404|model.*not found/i.test(raw)) {
    return { status: 'error', message: `${providerName} did not recognize the selected model ID.` };
  }
  return {
    status: 'error',
    message: raw.slice(0, 180) || `${providerName} request failed.`,
  };
}

type FreeQuantTaskKind = 'ping' | 'signal' | 'reflect' | 'optimize' | 'confluence' | 'formula';

interface InvokeOptions {
  providerId: AiProviderId;
  modelId: string;
  taskKind?: FreeQuantTaskKind;
  systemInstruction: string;
  userInput: string;
  timeoutMs: number;
  geminiClient: GoogleGenAI;
  geminiSchema?: Record<string, unknown>;
}

function safeJsonParse(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function num(val: unknown, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function buildFreeQuantJson(taskKind: FreeQuantTaskKind | undefined, modelId: string, userInput: string): string {
  const isConservative = /conservative/i.test(modelId);
  const isAggressive = /aggressive/i.test(modelId);
  const profileLabel = isConservative ? 'conservative' : isAggressive ? 'aggressive' : 'balanced';

  if (taskKind === 'ping') {
    return JSON.stringify({ ok: true, note: `built-in quant engine ready (${profileLabel}, no API key)` });
  }

  if (taskKind === 'formula') {
    const lower = userInput.toLowerCase();
    let spec = {
      name: 'Momentum Z-Score',
      shortCode: 'MZSC',
      expression: 'zscore(roc(close, 10), 20)',
      placement: 'subpane',
      color: '#38BDF8',
      entryRule: 'val > 1.2',
      exitRule: 'val < 0',
      description: 'Normalized 10-bar momentum reading relative to its 20-bar distribution (built-in quant preset).',
    };
    if (/hma|hull/.test(lower)) {
      spec = {
        name: 'Hull Moving Average 21',
        shortCode: 'HMA21',
        expression: 'hma(close, 21)',
        placement: 'overlay',
        color: '#A78BFA',
        entryRule: 'close > val',
        exitRule: 'close < val',
        description: 'Low-lag Hull trend overlay (built-in quant preset).',
      };
    } else if (/rsi/.test(lower)) {
      spec = {
        name: 'Smoothed RSI Pulse',
        shortCode: 'SRSI',
        expression: 'ema(rsi(close, 14), 5)',
        placement: 'subpane',
        color: '#F59E0B',
        entryRule: 'val < 35',
        exitRule: 'val > 65',
        description: '5-bar EMA-smoothed RSI(14) oscillator (built-in quant preset).',
      };
    } else if (/vol|squeeze|atr|band|breakout/.test(lower)) {
      spec = {
        name: 'Volatility Ratio',
        shortCode: 'VOLR',
        expression: 'atr(14) / stdev(close, 20)',
        placement: 'subpane',
        color: '#10B981',
        entryRule: 'val > 1.1',
        exitRule: 'val < 0.8',
        description: 'Compares range volatility (ATR) against close dispersion (built-in quant preset).',
      };
    } else if (/flow|delta|buy|imbal|pressure/.test(lower)) {
      spec = {
        name: 'Flow Pressure EMA',
        shortCode: 'FLOW',
        expression: 'ema((buyRatio - 0.5) * 100, 8)',
        placement: 'subpane',
        color: '#0ECB81',
        entryRule: 'val > 8',
        exitRule: 'val < -4',
        description: 'Smoothed taker buy/sell pressure proxy oscillator (built-in quant preset).',
      };
    } else if (/ema|trend|cross|ma\b|average/.test(lower)) {
      spec = {
        name: 'EMA Trend Ribbon',
        shortCode: 'EMAR',
        expression: '(ema(close, 9) - ema(close, 21)) / atr(14)',
        placement: 'subpane',
        color: '#38BDF8',
        entryRule: 'val > 0.35',
        exitRule: 'val < -0.1',
        description: 'ATR-normalized fast/slow EMA spread measuring trend impulse (built-in quant preset).',
      };
    } else if (/mean|reversion|z-?score|fade/.test(lower)) {
      spec = {
        name: 'Price Z-Score 20',
        shortCode: 'ZSC20',
        expression: 'zscore(close, 20)',
        placement: 'subpane',
        color: '#F472B6',
        entryRule: 'val < -1.8',
        exitRule: 'val > 0',
        description: '20-bar statistical deviation from mean close for reversion setups (built-in quant preset).',
      };
    }
    return JSON.stringify(spec);
  }

  const data = safeJsonParse(userInput);

  if (taskKind === 'signal') {
    const dir = String(data.signalDirection || 'neutral');
    const spreadBps = num(data.spreadBps, 0);
    const imb = num(data.volumeImbalance, 1);
    const rsi = num(data.rsi, 50);
    const atr = num(data.atr, 0);
    const emaFast = num(data.emaFast, 0);
    const emaSlow = num(data.emaSlow, 0);
    const params = (data.params && typeof data.params === 'object' ? data.params : {}) as Record<string, unknown>;
    const maxSpread = num(params.maxSpreadBps, 12);
    const minImb = isConservative ? Math.max(1.35, num(params.volumeImbalanceMin, 1.2)) : isAggressive ? 1.05 : num(params.volumeImbalanceMin, 1.2);
    const spreadCap = isConservative ? maxSpread * 0.75 : isAggressive ? maxSpread * 1.25 : maxSpread;
    const trendUp = emaFast >= emaSlow;

    let stance: 'Execute Long' | 'Execute Short' | 'Stand Aside' = 'Stand Aside';
    let summary = '';
    let invalidationNote = '';

    if (spreadBps > spreadCap) {
      stance = 'Stand Aside';
      summary = `[Free Quant · ${profileLabel}] Spread ${spreadBps.toFixed(1)} bps exceeds ${spreadCap.toFixed(1)} bps limit despite ${dir} signal (RSI ${rsi.toFixed(1)}, flow ${imb.toFixed(2)}x).`;
      invalidationNote = `Wait for spread to compress below ${spreadCap.toFixed(1)} bps before executing.`;
    } else if (dir === 'long' && trendUp && imb >= minImb && rsi < (isConservative ? 68 : 74)) {
      stance = 'Execute Long';
      summary = `[Free Quant · ${profileLabel}] EMA trend bullish, flow imbalance ${imb.toFixed(2)}x confirms demand, spread ${spreadBps.toFixed(1)} bps within cap, RSI ${rsi.toFixed(1)}.`;
      invalidationNote = `Invalidate if price loses fast EMA or drops > ${(atr * num(params.atrStopMult, 1.4)).toFixed(2)} from entry.`;
    } else if (dir === 'short' && !trendUp && imb >= minImb && rsi > (isConservative ? 32 : 26)) {
      stance = 'Execute Short';
      summary = `[Free Quant · ${profileLabel}] EMA trend bearish, selling pressure ${imb.toFixed(2)}x confirms supply, spread ${spreadBps.toFixed(1)} bps within cap, RSI ${rsi.toFixed(1)}.`;
      invalidationNote = `Invalidate if price reclaims fast EMA or rallies > ${(atr * num(params.atrStopMult, 1.4)).toFixed(2)} from entry.`;
    } else {
      stance = 'Stand Aside';
      summary = `[Free Quant · ${profileLabel}] Conditions mixed (dir=${dir}, EMA ${trendUp ? 'up' : 'down'}, RSI ${rsi.toFixed(1)}, flow ${imb.toFixed(2)}x, spread ${spreadBps.toFixed(1)} bps).`;
      invalidationNote = `Require trend + flow >= ${minImb.toFixed(2)}x alignment with clean RSI headroom.`;
    }
    return JSON.stringify({ stance, summary, invalidationNote });
  }

  if (taskKind === 'confluence') {
    const scorecard = (data.scorecard && typeof data.scorecard === 'object' ? data.scorecard : {}) as Record<string, unknown>;
    const totalScore = num(scorecard.compositeScore ?? scorecard.score ?? 50, 50);
    const bias = String(scorecard.bias ?? scorecard.verdict ?? scorecard.direction ?? 'neutral').toLowerCase();
    const longThresh = isConservative ? 72 : isAggressive ? 56 : 64;
    const shortThresh = isConservative ? 28 : isAggressive ? 44 : 36;
    const conflicts = Array.isArray(scorecard.conflicts) ? scorecard.conflicts.map(String) : [];

    let stance: 'Execute Long' | 'Execute Short' | 'Stand Aside' = 'Stand Aside';
    if ((/bull|long/.test(bias) && totalScore >= longThresh) || totalScore >= longThresh + 6) {
      stance = 'Execute Long';
    } else if ((/bear|short/.test(bias) && totalScore <= shortThresh) || totalScore <= shortThresh - 6) {
      stance = 'Execute Short';
    }

    const summary = `[Free Quant · ${profileLabel}] Composite confluence score is ${totalScore.toFixed(0)}/100 (${bias}). ${
      stance === 'Stand Aside'
        ? `Below ${profileLabel} conviction thresholds (${shortThresh}–${longThresh}) — staying flat protects capital.`
        : `Cross-pillar alignment clears the ${profileLabel} threshold for ${stance}.`
    }`;
    const trapWarning =
      conflicts.length > 0
        ? `Conflict noted: ${conflicts[0]}`
        : stance === 'Stand Aside'
          ? 'Mixed pillar alignment elevates whipsaw risk — wait for directional agreement.'
          : 'Respect hard ATR invalidation if regime shifts toward chop or spread widens.';
    return JSON.stringify({ stance, summary, trapWarning });
  }

  if (taskKind === 'reflect') {
    const cur = (data.currentParams && typeof data.currentParams === 'object' ? data.currentParams : {}) as Record<string, unknown>;
    const m = (data.metrics && typeof data.metrics === 'object' ? data.metrics : {}) as Record<string, unknown>;
    const base: StrategyParams = {
      emaFast: num(cur.emaFast, 9),
      emaSlow: num(cur.emaSlow, 21),
      rsiPeriod: num(cur.rsiPeriod, 14),
      rsiOversold: num(cur.rsiOversold, 30),
      rsiOverbought: num(cur.rsiOverbought, 70),
      atrStopMult: num(cur.atrStopMult, 1.5),
      atrTargetMult: num(cur.atrTargetMult, 2.5),
      volumeImbalanceMin: num(cur.volumeImbalanceMin, 1.25),
      maxSpreadBps: num(cur.maxSpreadBps, 10),
      cooldownBars: num(cur.cooldownBars, 2),
    };
    const winRate = num(m.winRate, 0.5);
    const pf = num(m.profitFactor, 1);
    const consec = num(m.consecutiveLosses, 0);
    const slip = num(m.avgSlippageBps, 2);

    const next = { ...base };
    const findings: string[] = [];
    if (consec >= 2 || winRate < 0.46) {
      next.cooldownBars = base.cooldownBars + 2;
      next.volumeImbalanceMin = base.volumeImbalanceMin + 0.15;
      findings.push(`Elevated loss clustering (WR ${(winRate * 100).toFixed(0)}%, streak ${consec}): raised cooldown & flow filter.`);
    }
    if (slip > 4) {
      next.maxSpreadBps = Math.max(2, base.maxSpreadBps - 1.5);
      findings.push(`Avg slippage ${slip.toFixed(1)} bps is dragging expectancy: tightened spread cap.`);
    }
    if (pf < 1.15) {
      next.atrTargetMult = base.atrTargetMult + (isAggressive ? 0.6 : 0.35);
      findings.push(`Profit factor ${pf.toFixed(2)} below target: extended reward-to-risk ratio.`);
    }
    if (findings.length === 0) {
      next.atrStopMult = isConservative ? base.atrStopMult + 0.1 : base.atrStopMult;
      findings.push(`Expectancy stable (PF ${pf.toFixed(2)}, WR ${(winRate * 100).toFixed(0)}%): minor bounded calibration only.`);
    }

    const regime = pf >= 1.3 ? 'Constructive Trend' : consec >= 3 ? 'High-Whipsaw Chop' : 'Mixed / Mean-Reverting';
    return JSON.stringify({
      regime,
      diagnosis: `[Free Quant · ${profileLabel}] Evaluated win rate ${(winRate * 100).toFixed(1)}%, profit factor ${pf.toFixed(2)}, slippage ${slip.toFixed(1)} bps, and streak ${consec}. Adjustments are deterministic rule mutations bounded for walk-forward testing.`,
      keyFindings: findings.slice(0, 3),
      riskAdjustment: isConservative ? 'Tightened selectivity and post-loss cooldown.' : 'Kept balanced risk budget pending 60/40 walk-forward validation.',
      proposedParams: clampStrategyParams(next, base),
      expectedImpact: 'Reduced chop exposure and improved spread/reward discipline.',
      confidence: 0.62,
    });
  }

  // optimize
  const cur = (data.currentParams && typeof data.currentParams === 'object' ? data.currentParams : {}) as Record<string, unknown>;
  const bt = (data.backtestSummary && typeof data.backtestSummary === 'object' ? data.backtestSummary : {}) as Record<string, unknown>;
  const base: StrategyParams = {
    emaFast: num(cur.emaFast, 9),
    emaSlow: num(cur.emaSlow, 21),
    rsiPeriod: num(cur.rsiPeriod, 14),
    rsiOversold: num(cur.rsiOversold, 30),
    rsiOverbought: num(cur.rsiOverbought, 70),
    atrStopMult: num(cur.atrStopMult, 1.5),
    atrTargetMult: num(cur.atrTargetMult, 2.5),
    volumeImbalanceMin: num(cur.volumeImbalanceMin, 1.25),
    maxSpreadBps: num(cur.maxSpreadBps, 10),
    cooldownBars: num(cur.cooldownBars, 2),
  };
  const pf = num(bt.profitFactor, 1);
  const dd = num(bt.maxDrawdownPct, 0);
  const wr = num(bt.winRate, 0.5);
  const trades = num(bt.totalTrades, 0);
  const next = { ...base };
  const warnings: string[] = ['Built-in free quant heuristic — always verify with the 60/40 walk-forward gate.'];

  if (dd > 10 || pf < 1.1) {
    next.atrStopMult = base.atrStopMult + 0.15;
    next.atrTargetMult = base.atrTargetMult + 0.4;
    next.cooldownBars = base.cooldownBars + 1;
  } else {
    next.emaFast = isAggressive ? Math.max(5, base.emaFast - 1) : base.emaFast + 1;
    next.emaSlow = base.emaSlow + (isConservative ? 3 : 1);
  }
  if (wr < 0.42) {
    next.volumeImbalanceMin = base.volumeImbalanceMin + 0.15;
  }
  if (trades < 15) {
    warnings.push('Low trade sample (<15): widen timeframe or bar count before trusting parameter shifts.');
  }

  return JSON.stringify({
    rationale: `[Free Quant · ${profileLabel}] Adjusted stops/targets and trend smoothing based on PF ${pf.toFixed(2)}, WR ${(wr * 100).toFixed(0)}%, and max DD ${dd.toFixed(1)}% over ${trades} trades.`,
    expectedImpact: 'Targets cleaner trend filtering and lower drawdown; confirm out-of-sample before promoting live.',
    warnings,
    proposedParams: clampStrategyParams(next, base),
  });
}

async function invokeProviderJson(opts: InvokeOptions): Promise<{ rawText: string; latencyMs: number }> {
  const startedAt = Date.now();
  const spec = PROVIDER_SPECS.find((p) => p.id === opts.providerId);
  if (!spec) {
    throw new Error(`Unknown provider: ${opts.providerId}`);
  }

  // Built-in zero-key free quantitative rule engine
  if (spec.protocol === 'builtin-free') {
    const rawText = buildFreeQuantJson(opts.taskKind, opts.modelId, opts.userInput);
    return { rawText, latencyMs: Math.max(1, Date.now() - startedAt) };
  }

  // Gemini adapter (preserves @google/genai Interactions API pattern)
  if (spec.protocol === 'gemini') {
    const apiKey = getProviderApiKey('gemini');
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
    }
    const timeoutPromise = new Promise<never>((_, reject) => {
      const t = setTimeout(() => reject(Object.assign(new Error('Request aborted'), { name: 'AbortError' })), opts.timeoutMs);
      t.unref?.();
    });

    const callPromise = opts.geminiClient.interactions.create({
      model: opts.modelId || 'gemini-helium',
      store: false,
      system_instruction: opts.systemInstruction,
      input: opts.userInput,
      response_format: opts.geminiSchema
        ? {
            type: 'text',
            mime_type: 'application/json',
            schema: opts.geminiSchema,
          }
        : undefined,
    });

    const interaction = await Promise.race([callPromise, timeoutPromise]);
    const text = interaction.output_text?.trim();
    if (!text) {
      throw new Error('Gemini returned an empty response.');
    }
    return { rawText: text, latencyMs: Date.now() - startedAt };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

  try {
    // Anthropic Messages API adapter
    if (spec.protocol === 'anthropic') {
      const apiKey = getProviderApiKey('anthropic');
      if (!apiKey) {
        throw new Error('ANTHROPIC_API_KEY is not configured in Settings > Secrets.');
      }
      const res = await fetch(`${spec.baseUrl}/messages`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: opts.modelId,
          max_tokens: 1024,
          system: `${opts.systemInstruction}\nRespond ONLY with valid raw JSON matching the requested schema. No markdown fences.`,
          messages: [{ role: 'user', content: opts.userInput }],
        }),
      });
      const textBody = await res.text();
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${textBody.slice(0, 180)}`);
      }
      const parsed = JSON.parse(textBody) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const output = parsed.content?.find((c) => c.type === 'text')?.text?.trim();
      if (!output) {
        throw new Error('Claude returned an empty response.');
      }
      return { rawText: output, latencyMs: Date.now() - startedAt };
    }

    // OpenAI-compatible Chat Completions adapter (OpenAI, Qwen, DeepSeek, OpenRouter, Groq, Mistral, Custom)
    let baseUrl = spec.baseUrl || '';
    let apiKey = getProviderApiKey(opts.providerId);
    if (opts.providerId === 'custom') {
      const checked = validateCustomBaseUrl();
      if (!checked.url) {
        throw new Error(checked.issue || 'CUSTOM_AI_BASE_URL is not configured.');
      }
      baseUrl = checked.url;
    } else if (!apiKey) {
      throw new Error(`${spec.secretEnvVars[0]} is not configured in Settings > Secrets.`);
    }

    const endpoint = baseUrl.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl.replace(/\/+$/, '')}/chat/completions`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    if (opts.providerId === 'openrouter') {
      headers['HTTP-Referer'] = process.env.APP_URL || 'https://strata-desk.local';
      headers['X-Title'] = 'Strata Desk';
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify({
        model: opts.modelId,
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content: `${opts.systemInstruction}\nReturn ONLY a single valid JSON object matching the schema. Do not wrap in markdown or add prose outside JSON.`,
          },
          { role: 'user', content: opts.userInput },
        ],
      }),
    });

    const textBody = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${textBody.slice(0, 180)}`);
    }
    const parsed = JSON.parse(textBody) as {
      choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    };
    const msgContent = parsed.choices?.[0]?.message?.content;
    const output =
      typeof msgContent === 'string'
        ? msgContent.trim()
        : Array.isArray(msgContent)
          ? msgContent.map((part) => part.text || '').join('').trim()
          : '';
    if (!output) {
      throw new Error(`${spec.name} returned an empty response.`);
    }
    return { rawText: output, latencyMs: Date.now() - startedAt };
  } finally {
    clearTimeout(timer);
  }
}

export function resolveEffectiveTargets(
  rawConfig?: Partial<AiBrainConfig>
): { config: AiBrainConfig; targets: AiProviderId[]; unconfigured: AiProviderId[] } {
  const parsed = AI_BRAIN_CONFIG_SCHEMA.safeParse(rawConfig ?? {});
  const config: AiBrainConfig = parsed.success
    ? (parsed.data as AiBrainConfig)
    : {
        mode: 'single',
        primaryProviderId: 'gemini',
        enabledPanelIds: ['gemini'],
        modelOverrides: {},
        quorumRule: 'majority',
        timeoutMs: 18000,
        tieBreaker: 'stand_aside',
      };

  const descriptors = getProviderDescriptors();
  const isConfigured = (id: AiProviderId) =>
    Boolean(descriptors.find((d) => d.id === id)?.configured);

  const requestedList: AiProviderId[] =
    config.mode === 'consensus'
      ? Array.from(
          new Set(
            config.enabledPanelIds.length > 0
              ? config.enabledPanelIds
              : [config.primaryProviderId]
          )
        )
      : [config.primaryProviderId];

  const targets = requestedList.filter(isConfigured);
  const unconfigured = requestedList.filter((id) => !isConfigured(id));
  return { config, targets, unconfigured };
}

function getRequiredQuorum(
  quorumRule: AiBrainConfig['quorumRule'],
  requestedCount: number
): number {
  if (requestedCount <= 1) return 1;
  if (quorumRule === 'unanimous') return requestedCount;
  if (quorumRule === 'min_two') return Math.min(2, requestedCount);
  return Math.floor(requestedCount / 2) + 1;
}

function providerName(id: AiProviderId): string {
  return PROVIDER_SPECS.find((p) => p.id === id)?.name || id;
}

function formatProviderSummary(
  mode: AiBrainConfig['mode'],
  ratio: AiAgreementRatio,
  okVotes: AiVoteRecord[]
): string {
  const names = okVotes.map((v) => v.providerName).join(', ');
  if (mode === 'single' && ratio.requested === 1) {
    return okVotes[0] ? `${okVotes[0].providerName} (${okVotes[0].modelId})` : 'No responder';
  }
  return `Consensus ${ratio.aligned}/${ratio.requested}${names ? ` · ${names}` : ''}`;
}

export async function testProviderConnection(
  providerId: AiProviderId,
  modelId: string | undefined,
  geminiClient: GoogleGenAI
): Promise<AiProviderTestResult> {
  const resolvedModel = resolveModelId(providerId, modelId ? { modelOverrides: { [providerId]: modelId } } : undefined);
  const startedAt = Date.now();
  try {
    const { rawText, latencyMs } = await invokeProviderJson({
      providerId,
      modelId: resolvedModel,
      taskKind: 'ping',
      systemInstruction: 'Connectivity test. Reply ONLY with JSON: {"ok": true, "note": "ready"}',
      userInput: 'ping',
      timeoutMs: 12000,
      geminiClient,
      geminiSchema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          note: { type: 'string' },
        },
        required: ['ok', 'note'],
      },
    });
    const json = JSON.parse(extractJsonObjectText(rawText));
    const valid = TEST_OUTPUT_SCHEMA.safeParse(json);
    return {
      ok: true,
      providerId,
      modelId: resolvedModel,
      latencyMs,
      note: valid.success ? valid.data.note : 'Connected',
    };
  } catch (err) {
    const mapped = sanitizeProviderError(providerName(providerId), err);
    return {
      ok: false,
      providerId,
      modelId: resolvedModel,
      latencyMs: Date.now() - startedAt,
      error: mapped.message,
    };
  }
}

export async function runSignalConsensus(
  payload: unknown,
  rawConfig: Partial<AiBrainConfig> | undefined,
  geminiClient: GoogleGenAI
) {
  const { config, targets, unconfigured } = resolveEffectiveTargets(rawConfig);
  if (targets.length === 0) {
    return {
      errorStatus: 503,
      error:
        'No selected AI brain has a configured Server Secret. Add an API key in Settings > Secrets or pick a ready provider in AI Brains.',
    };
  }

  const systemInstruction =
    'You are a terse execution trader reviewing a live scalping snapshot. Return a crisp JSON verdict with keys "stance" ("Execute Long" | "Execute Short" | "Stand Aside"), "summary" (1-2 sentences citing spread, ATR, RSI, EMA trend, order-flow imbalance), and "invalidationNote" (1 concise sentence).';

  const geminiSchema = {
    type: 'object',
    properties: {
      stance: { type: 'string', enum: ['Execute Long', 'Execute Short', 'Stand Aside'] },
      summary: { type: 'string' },
      invalidationNote: { type: 'string' },
    },
    required: ['stance', 'summary', 'invalidationNote'],
  };

  const results = await Promise.all(
    targets.map(async (providerId): Promise<AiVoteRecord> => {
      const modelId = resolveModelId(providerId, config);
      const t0 = Date.now();
      try {
        const { rawText, latencyMs } = await invokeProviderJson({
          providerId,
          modelId,
          taskKind: 'signal',
          systemInstruction,
          userInput: JSON.stringify(payload),
          timeoutMs: config.timeoutMs,
          geminiClient,
          geminiSchema,
        });
        const json = JSON.parse(extractJsonObjectText(rawText));
        const valid = SIGNAL_OUTPUT_SCHEMA.safeParse(json);
        if (!valid.success) {
          return {
            providerId,
            providerName: providerName(providerId),
            modelId,
            status: 'error',
            latencyMs,
            summary: 'Malformed response',
            errorMessage: 'Response did not match the required signal JSON format.',
          };
        }
        return {
          providerId,
          providerName: providerName(providerId),
          modelId,
          status: 'ok',
          latencyMs,
          stance: valid.data.stance,
          summary: valid.data.summary,
          detail: valid.data.invalidationNote,
        };
      } catch (err) {
        const mapped = sanitizeProviderError(providerName(providerId), err);
        return {
          providerId,
          providerName: providerName(providerId),
          modelId,
          status: mapped.status,
          latencyMs: Date.now() - t0,
          summary: mapped.status === 'timeout' ? 'Timed out' : 'Request failed',
          errorMessage: mapped.message,
        };
      }
    })
  );

  const unconfiguredVotes: AiVoteRecord[] = unconfigured.map((id) => ({
    providerId: id,
    providerName: providerName(id),
    modelId: resolveModelId(id, config),
    status: 'unconfigured',
    latencyMs: 0,
    summary: 'Missing Secret',
    errorMessage: 'Server Secret not configured.',
  }));

  const allVotes = [...results, ...unconfiguredVotes];
  const okVotes = results.filter((v) => v.status === 'ok' && v.stance);
  if (okVotes.length === 0) {
    return {
      errorStatus: 502,
      error: results[0]?.errorMessage || 'All selected AI providers failed to respond.',
      votes: allVotes,
    };
  }

  const counts = new Map<'Execute Long' | 'Execute Short' | 'Stand Aside', number>();
  okVotes.forEach((v) => {
    const s = v.stance as 'Execute Long' | 'Execute Short' | 'Stand Aside';
    counts.set(s, (counts.get(s) ?? 0) + 1);
  });

  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const topStance = sorted[0][0];
  const topCount = sorted[0][1];
  const tied = sorted.length > 1 && sorted[1][1] === topCount;
  const requested = allVotes.length;
  const required = getRequiredQuorum(config.quorumRule, requested);

  let finalStance: 'Execute Long' | 'Execute Short' | 'Stand Aside' = topStance;
  let consensusStatus: AiConsensusStatus = 'single';
  let dissentSummary = '';

  if (requested === 1) {
    consensusStatus = 'single';
  } else if (tied) {
    consensusStatus = 'split';
    if (config.tieBreaker === 'primary') {
      const primaryVote = okVotes.find((v) => v.providerId === config.primaryProviderId);
      finalStance = (primaryVote?.stance as 'Execute Long' | 'Execute Short' | 'Stand Aside') || 'Stand Aside';
      dissentSummary = `Split vote broken by primary brain (${providerName(config.primaryProviderId)}).`;
    } else {
      finalStance = 'Stand Aside';
      dissentSummary = `Split vote (${sorted.map(([s, c]) => `${c} ${s}`).join(' vs ')}) — defaulting to Stand Aside.`;
    }
  } else if (topCount < required) {
    consensusStatus = 'quorum_not_met';
    finalStance = 'Stand Aside';
    dissentSummary = `Quorum not met (${topCount}/${requested} aligned, need ${required}) — defaulting to Stand Aside.`;
  } else {
    consensusStatus = 'aligned';
    const dissenting = okVotes.filter((v) => v.stance !== topStance);
    if (dissenting.length > 0) {
      dissentSummary = `Dissent: ${dissenting.map((v) => `${v.providerName} (${v.stance})`).join(', ')}.`;
    }
  }

  const anchor = okVotes.find((v) => v.stance === finalStance) || okVotes[0];
  const ratio: AiAgreementRatio = {
    aligned: topStance === finalStance ? topCount : okVotes.filter((v) => v.stance === finalStance).length,
    responded: okVotes.length,
    requested,
  };

  return {
    data: {
      stance: finalStance,
      summary: anchor.summary,
      invalidationNote: anchor.detail || 'Re-evaluate if structure breaks or spread widens.',
      consensusStatus,
      agreementRatio: ratio,
      dissentSummary: dissentSummary || undefined,
      providerSummary: formatProviderSummary(config.mode, ratio, okVotes),
      votes: allVotes,
    },
  };
}

export async function runReflectionConsensus(
  payload: {
    symbol: string;
    assetClass: string;
    currentParams: StrategyParams;
    recentTrades: unknown[];
    metrics: Record<string, unknown>;
  },
  rawConfig: Partial<AiBrainConfig> | undefined,
  geminiClient: GoogleGenAI
) {
  const { config, targets, unconfigured } = resolveEffectiveTargets(rawConfig);
  if (targets.length === 0) {
    return {
      errorStatus: 503,
      error:
        'No selected AI brain has a configured Server Secret. Add an API key in Settings > Secrets or pick a ready provider in AI Brains.',
    };
  }

  const systemInstruction =
    'You are an institutional quantitative scalping strategist. Analyze closed trade telemetry and current risk headroom, diagnose structural failure modes (slippage, stop placement, overtrading, whipsaw regime), and propose bounded parameter mutations. Return ONLY JSON with keys: regime (string), diagnosis (2-3 crisp sentences), keyFindings (array of 3 concise strings), riskAdjustment (string), proposedParams (object with numeric emaFast, emaSlow, rsiPeriod, rsiOversold, rsiOverbought, atrStopMult, atrTargetMult, volumeImbalanceMin, maxSpreadBps, cooldownBars), expectedImpact (string), confidence (0.1 to 0.95).';

  const geminiSchema = {
    type: 'object',
    properties: {
      regime: { type: 'string' },
      diagnosis: { type: 'string' },
      keyFindings: { type: 'array', items: { type: 'string' } },
      riskAdjustment: { type: 'string' },
      proposedParams: {
        type: 'object',
        properties: {
          emaFast: { type: 'number' },
          emaSlow: { type: 'number' },
          rsiPeriod: { type: 'number' },
          rsiOversold: { type: 'number' },
          rsiOverbought: { type: 'number' },
          atrStopMult: { type: 'number' },
          atrTargetMult: { type: 'number' },
          volumeImbalanceMin: { type: 'number' },
          maxSpreadBps: { type: 'number' },
          cooldownBars: { type: 'number' },
        },
        required: [
          'emaFast',
          'emaSlow',
          'rsiPeriod',
          'rsiOversold',
          'rsiOverbought',
          'atrStopMult',
          'atrTargetMult',
          'volumeImbalanceMin',
          'maxSpreadBps',
          'cooldownBars',
        ],
      },
      expectedImpact: { type: 'string' },
      confidence: { type: 'number' },
    },
    required: [
      'regime',
      'diagnosis',
      'keyFindings',
      'riskAdjustment',
      'proposedParams',
      'expectedImpact',
      'confidence',
    ],
  };

  interface ParsedReflection {
    vote: AiVoteRecord;
    regime: string;
    diagnosis: string;
    keyFindings: string[];
    riskAdjustment: string;
    expectedImpact: string;
    confidence: number;
    params: StrategyParams;
  }

  const results = await Promise.all(
    targets.map(async (providerId): Promise<{ ok: true; item: ParsedReflection } | { ok: false; vote: AiVoteRecord }> => {
      const modelId = resolveModelId(providerId, config);
      const t0 = Date.now();
      try {
        const { rawText, latencyMs } = await invokeProviderJson({
          providerId,
          modelId,
          taskKind: 'reflect',
          systemInstruction,
          userInput: JSON.stringify({
            task: 'Post-trade self-improvement audit',
            ...payload,
            recentTrades: payload.recentTrades.slice(0, 35),
          }),
          timeoutMs: config.timeoutMs,
          geminiClient,
          geminiSchema,
        });
        const json = JSON.parse(extractJsonObjectText(rawText));
        const valid = REFLECT_OUTPUT_SCHEMA.safeParse(json);
        if (!valid.success) {
          return {
            ok: false,
            vote: {
              providerId,
              providerName: providerName(providerId),
              modelId,
              status: 'error',
              latencyMs,
              summary: 'Malformed response',
              errorMessage: 'Response did not match the required reflection JSON format.',
            },
          };
        }
        const safeParams = clampStrategyParams(valid.data.proposedParams, payload.currentParams);
        return {
          ok: true,
          item: {
            vote: {
              providerId,
              providerName: providerName(providerId),
              modelId,
              status: 'ok',
              latencyMs,
              stance: valid.data.regime,
              summary: valid.data.diagnosis,
              detail: valid.data.riskAdjustment,
              confidence: Math.min(0.95, Math.max(0.1, valid.data.confidence)),
              proposedParams: safeParams,
            },
            regime: valid.data.regime,
            diagnosis: valid.data.diagnosis,
            keyFindings: valid.data.keyFindings.slice(0, 5),
            riskAdjustment: valid.data.riskAdjustment,
            expectedImpact: valid.data.expectedImpact,
            confidence: Math.min(0.95, Math.max(0.1, valid.data.confidence)),
            params: safeParams,
          },
        };
      } catch (err) {
        const mapped = sanitizeProviderError(providerName(providerId), err);
        return {
          ok: false,
          vote: {
            providerId,
            providerName: providerName(providerId),
            modelId,
            status: mapped.status,
            latencyMs: Date.now() - t0,
            summary: mapped.status === 'timeout' ? 'Timed out' : 'Request failed',
            errorMessage: mapped.message,
          },
        };
      }
    })
  );

  const unconfiguredVotes: AiVoteRecord[] = unconfigured.map((id) => ({
    providerId: id,
    providerName: providerName(id),
    modelId: resolveModelId(id, config),
    status: 'unconfigured',
    latencyMs: 0,
    summary: 'Missing Secret',
    errorMessage: 'Server Secret not configured.',
  }));

  const okItems = results.filter((r): r is { ok: true; item: ParsedReflection } => r.ok).map((r) => r.item);
  const allVotes: AiVoteRecord[] = [
    ...results.map((r) => (r.ok ? r.item.vote : r.vote)),
    ...unconfiguredVotes,
  ];

  if (okItems.length === 0) {
    const firstErr = allVotes.find((v) => v.errorMessage)?.errorMessage;
    return {
      errorStatus: 502,
      error: firstErr || 'All selected AI providers failed to respond.',
      votes: allVotes,
    };
  }

  const requested = allVotes.length;
  const required = getRequiredQuorum(config.quorumRule, requested);
  const ratio: AiAgreementRatio = {
    aligned: okItems.length,
    responded: okItems.length,
    requested,
  };

  let consensusStatus: AiConsensusStatus = 'single';
  let dissentSummary: string | undefined;
  if (requested > 1) {
    if (okItems.length < required) {
      consensusStatus = 'quorum_not_met';
      dissentSummary = `Only ${okItems.length}/${requested} brains responded (quorum requires ${required}) — auto-promotion held.`;
    } else {
      consensusStatus = 'aligned';
      const stopSpread = Math.max(...okItems.map((i) => i.params.atrStopMult)) - Math.min(...okItems.map((i) => i.params.atrStopMult));
      if (stopSpread > 0.8) {
        consensusStatus = 'split';
        dissentSummary = `Stop multiplier proposals diverged by ${stopSpread.toFixed(2)}× ATR; using bounded median parameters.`;
      }
    }
  }

  const primary =
    okItems.find((i) => i.vote.providerId === config.primaryProviderId) || okItems[0];
  const mergedParams = computeMedianParams(
    okItems.map((i) => i.params),
    payload.currentParams
  );
  const mergedFindings = Array.from(
    new Set(okItems.flatMap((i) => i.keyFindings))
  ).slice(0, 6);
  const avgConfidence = Number(
    (okItems.reduce((acc, i) => acc + i.confidence, 0) / okItems.length).toFixed(2)
  );

  return {
    data: {
      regime: primary.regime,
      diagnosis: primary.diagnosis,
      keyFindings: mergedFindings,
      riskAdjustment: primary.riskAdjustment,
      proposedParams: mergedParams,
      expectedImpact: primary.expectedImpact,
      confidence: avgConfidence,
      consensusStatus,
      agreementRatio: ratio,
      dissentSummary,
      providerSummary: formatProviderSummary(
        config.mode,
        ratio,
        okItems.map((i) => i.vote)
      ),
      votes: allVotes,
    },
  };
}

export async function runOptimizeConsensus(
  payload: {
    symbol: string;
    timeframe: string;
    assetClass: string;
    currentParams: StrategyParams;
    backtestSummary: Record<string, unknown>;
  },
  rawConfig: Partial<AiBrainConfig> | undefined,
  geminiClient: GoogleGenAI
) {
  const { config, targets, unconfigured } = resolveEffectiveTargets(rawConfig);
  if (targets.length === 0) {
    return {
      errorStatus: 503,
      error:
        'No selected AI brain has a configured Server Secret. Add an API key in Settings > Secrets or pick a ready provider in AI Brains.',
    };
  }

  const systemInstruction =
    'You are a systematic futures, equity, and crypto scalping researcher. Given backtest metrics and current strategy parameters, propose the next parameter iteration designed to improve risk-adjusted expectancy (Sharpe, profit factor, drawdown control) without overfitting. Return ONLY JSON with keys: rationale (string), expectedImpact (string), warnings (array of strings), proposedParams (object with numeric emaFast, emaSlow, rsiPeriod, rsiOversold, rsiOverbought, atrStopMult, atrTargetMult, volumeImbalanceMin, maxSpreadBps, cooldownBars).';

  const geminiSchema = {
    type: 'object',
    properties: {
      rationale: { type: 'string' },
      expectedImpact: { type: 'string' },
      warnings: { type: 'array', items: { type: 'string' } },
      proposedParams: {
        type: 'object',
        properties: {
          emaFast: { type: 'number' },
          emaSlow: { type: 'number' },
          rsiPeriod: { type: 'number' },
          rsiOversold: { type: 'number' },
          rsiOverbought: { type: 'number' },
          atrStopMult: { type: 'number' },
          atrTargetMult: { type: 'number' },
          volumeImbalanceMin: { type: 'number' },
          maxSpreadBps: { type: 'number' },
          cooldownBars: { type: 'number' },
        },
        required: [
          'emaFast',
          'emaSlow',
          'rsiPeriod',
          'rsiOversold',
          'rsiOverbought',
          'atrStopMult',
          'atrTargetMult',
          'volumeImbalanceMin',
          'maxSpreadBps',
          'cooldownBars',
        ],
      },
    },
    required: ['rationale', 'expectedImpact', 'warnings', 'proposedParams'],
  };

  interface ParsedOpt {
    vote: AiVoteRecord;
    rationale: string;
    expectedImpact: string;
    warnings: string[];
    params: StrategyParams;
  }

  const results = await Promise.all(
    targets.map(async (providerId): Promise<{ ok: true; item: ParsedOpt } | { ok: false; vote: AiVoteRecord }> => {
      const modelId = resolveModelId(providerId, config);
      const t0 = Date.now();
      try {
        const { rawText, latencyMs } = await invokeProviderJson({
          providerId,
          modelId,
          taskKind: 'optimize',
          systemInstruction,
          userInput: JSON.stringify(payload),
          timeoutMs: config.timeoutMs,
          geminiClient,
          geminiSchema,
        });
        const json = JSON.parse(extractJsonObjectText(rawText));
        const valid = OPTIMIZE_OUTPUT_SCHEMA.safeParse(json);
        if (!valid.success) {
          return {
            ok: false,
            vote: {
              providerId,
              providerName: providerName(providerId),
              modelId,
              status: 'error',
              latencyMs,
              summary: 'Malformed response',
              errorMessage: 'Response did not match the required optimizer JSON format.',
            },
          };
        }
        const safeParams = clampStrategyParams(valid.data.proposedParams, payload.currentParams);
        return {
          ok: true,
          item: {
            vote: {
              providerId,
              providerName: providerName(providerId),
              modelId,
              status: 'ok',
              latencyMs,
              stance: `Stop ${safeParams.atrStopMult}× / Tgt ${safeParams.atrTargetMult}×`,
              summary: valid.data.rationale,
              detail: valid.data.expectedImpact,
              warnings: valid.data.warnings.slice(0, 4),
              proposedParams: safeParams,
            },
            rationale: valid.data.rationale,
            expectedImpact: valid.data.expectedImpact,
            warnings: valid.data.warnings.slice(0, 4),
            params: safeParams,
          },
        };
      } catch (err) {
        const mapped = sanitizeProviderError(providerName(providerId), err);
        return {
          ok: false,
          vote: {
            providerId,
            providerName: providerName(providerId),
            modelId,
            status: mapped.status,
            latencyMs: Date.now() - t0,
            summary: mapped.status === 'timeout' ? 'Timed out' : 'Request failed',
            errorMessage: mapped.message,
          },
        };
      }
    })
  );

  const unconfiguredVotes: AiVoteRecord[] = unconfigured.map((id) => ({
    providerId: id,
    providerName: providerName(id),
    modelId: resolveModelId(id, config),
    status: 'unconfigured',
    latencyMs: 0,
    summary: 'Missing Secret',
    errorMessage: 'Server Secret not configured.',
  }));

  const okItems = results.filter((r): r is { ok: true; item: ParsedOpt } => r.ok).map((r) => r.item);
  const allVotes: AiVoteRecord[] = [
    ...results.map((r) => (r.ok ? r.item.vote : r.vote)),
    ...unconfiguredVotes,
  ];

  if (okItems.length === 0) {
    const firstErr = allVotes.find((v) => v.errorMessage)?.errorMessage;
    return {
      errorStatus: 502,
      error: firstErr || 'All selected AI providers failed to respond.',
      votes: allVotes,
    };
  }

  const requested = allVotes.length;
  const required = getRequiredQuorum(config.quorumRule, requested);
  const ratio: AiAgreementRatio = {
    aligned: okItems.length,
    responded: okItems.length,
    requested,
  };

  let consensusStatus: AiConsensusStatus = 'single';
  let dissentSummary: string | undefined;
  if (requested > 1) {
    consensusStatus = okItems.length < required ? 'quorum_not_met' : 'aligned';
    if (okItems.length < required) {
      dissentSummary = `Only ${okItems.length}/${requested} brains responded (quorum requires ${required}).`;
    }
  }

  const primary =
    okItems.find((i) => i.vote.providerId === config.primaryProviderId) || okItems[0];
  const mergedParams = computeMedianParams(
    okItems.map((i) => i.params),
    payload.currentParams
  );
  const mergedWarnings = Array.from(new Set(okItems.flatMap((i) => i.warnings))).slice(0, 6);

  return {
    data: {
      rationale: primary.rationale,
      expectedImpact: primary.expectedImpact,
      warnings: mergedWarnings,
      proposedParams: mergedParams,
      consensusStatus,
      agreementRatio: ratio,
      dissentSummary,
      providerSummary: formatProviderSummary(
        config.mode,
        ratio,
        okItems.map((i) => i.vote)
      ),
      votes: allVotes,
    },
  };
}

export async function generateIndicatorFormula(
  prompt: string,
  rawConfig: Partial<AiBrainConfig> | undefined,
  geminiClient: GoogleGenAI
) {
  const { config, targets } = resolveEffectiveTargets(rawConfig);
  if (targets.length === 0) {
    return {
      errorStatus: 503,
      error: 'No selected AI brain has a configured Server Secret. Add an API key in Settings > Secrets.',
    };
  }
  const providerId = targets[0];
  const modelId = resolveModelId(providerId, config);

  const systemInstruction = `You convert plain-English trading indicator requests into a SAFE, zero-eval Strata Desk formula.
ALLOWED series variables: open, high, low, close, volume, buyRatio, hl2, hlc3, ohlc4, barIndex, val (only inside entryRule/exitRule referencing the indicator output).
ALLOWED functions: sma(x,n), ema(x,n), hma(x,n), rsi(x,n), atr(n), stdev(x,n), highest(x,n), lowest(x,n), zscore(x,n), roc(x,n), lag(x,n), abs(x), sqrt(x), log(x), min(a,b), max(a,b).
ALLOWED operators: + - * / ^ ( ) > < >= <= == !=
NO JavaScript, NO ternary ?:, NO arrays, NO semicolons.
Return ONLY valid JSON with keys: name, shortCode (max 8 uppercase chars), expression, placement ("overlay" if price-scaled like moving averages, else "subpane"), color (hex like "#38BDF8"), entryRule (e.g. "val > 0.5" or "close > val"), exitRule (e.g. "val < 0"), description.`;

  const geminiSchema = {
    type: 'object',
    properties: {
      name: { type: 'string' },
      shortCode: { type: 'string' },
      expression: { type: 'string' },
      placement: { type: 'string', enum: ['overlay', 'subpane'] },
      color: { type: 'string' },
      entryRule: { type: 'string' },
      exitRule: { type: 'string' },
      description: { type: 'string' },
    },
    required: ['name', 'shortCode', 'expression', 'placement', 'description'],
  };

  try {
    const { rawText } = await invokeProviderJson({
      providerId,
      modelId,
      taskKind: 'formula',
      systemInstruction,
      userInput: prompt,
      timeoutMs: config.timeoutMs,
      geminiClient,
      geminiSchema,
    });
    const json = JSON.parse(extractJsonObjectText(rawText));
    const parsed = INDICATOR_FORMULA_SCHEMA.safeParse(json);
    if (!parsed.success) {
      return { errorStatus: 502, error: 'AI returned an invalid indicator definition.' };
    }
    const exprCheck = validateFormula(parsed.data.expression);
    if (!exprCheck.ok) {
      return {
        errorStatus: 422,
        error: `AI generated an unsupported formula (${exprCheck.error}). Try rephrasing using SMA, EMA, HMA, RSI, ATR, Z-Score, or ROC.`,
      };
    }
    const cleanEntry = parsed.data.entryRule?.trim() || '';
    const cleanExit = parsed.data.exitRule?.trim() || '';
    return {
      data: {
        name: parsed.data.name.trim(),
        shortCode: parsed.data.shortCode.trim().toUpperCase().slice(0, 10),
        expression: parsed.data.expression.trim(),
        placement: parsed.data.placement,
        color: parsed.data.color,
        entryRule: cleanEntry && validateFormula(cleanEntry).ok ? cleanEntry : '',
        exitRule: cleanExit && validateFormula(cleanExit).ok ? cleanExit : '',
        description: parsed.data.description.trim(),
        providerName: providerName(providerId),
      },
    };
  } catch (err) {
    const mapped = sanitizeProviderError(providerName(providerId), err);
    return { errorStatus: 502, error: mapped.message };
  }
}

export async function runConfluenceConsensus(
  payload: unknown,
  rawConfig: Partial<AiBrainConfig> | undefined,
  geminiClient: GoogleGenAI
) {
  const { config, targets, unconfigured } = resolveEffectiveTargets(rawConfig);
  if (targets.length === 0) {
    return {
      errorStatus: 503,
      error: 'No selected AI brain has a configured Server Secret. Add an API key in Settings > Secrets.',
    };
  }

  const systemInstruction =
    'You are an institutional multi-discipline trading strategist reviewing a unified confluence snapshot combining Indicators/Orderflow L2, Quant/Applied Math (Hurst, OU Half-Life, Kalman, Entropy, Variance Ratio, FDI, FFT cycle), W.D. Gann (1x1 fan, Square of 9, swings), and Chart/Harmonic/Candlestick/SMC patterns. Return ONLY JSON with keys: "stance" ("Execute Long" | "Execute Short" | "Stand Aside"), "summary" (2 crisp sentences synthesizing alignment across pillars), and "trapWarning" (1 sentence flagging the biggest conflict or regime trap).';

  const geminiSchema = {
    type: 'object',
    properties: {
      stance: { type: 'string', enum: ['Execute Long', 'Execute Short', 'Stand Aside'] },
      summary: { type: 'string' },
      trapWarning: { type: 'string' },
    },
    required: ['stance', 'summary', 'trapWarning'],
  };

  const results = await Promise.all(
    targets.map(async (providerId): Promise<AiVoteRecord> => {
      const modelId = resolveModelId(providerId, config);
      const t0 = Date.now();
      try {
        const { rawText, latencyMs } = await invokeProviderJson({
          providerId,
          modelId,
          taskKind: 'confluence',
          systemInstruction,
          userInput: JSON.stringify(payload),
          timeoutMs: config.timeoutMs,
          geminiClient,
          geminiSchema,
        });
        const json = JSON.parse(extractJsonObjectText(rawText));
        const valid = CONFLUENCE_OUTPUT_SCHEMA.safeParse(json);
        if (!valid.success) {
          return {
            providerId,
            providerName: providerName(providerId),
            modelId,
            status: 'error',
            latencyMs,
            summary: 'Malformed response',
            errorMessage: 'Response did not match the required confluence JSON format.',
          };
        }
        return {
          providerId,
          providerName: providerName(providerId),
          modelId,
          status: 'ok',
          latencyMs,
          stance: valid.data.stance,
          summary: valid.data.summary,
          detail: valid.data.trapWarning,
        };
      } catch (err) {
        const mapped = sanitizeProviderError(providerName(providerId), err);
        return {
          providerId,
          providerName: providerName(providerId),
          modelId,
          status: mapped.status,
          latencyMs: Date.now() - t0,
          summary: mapped.status === 'timeout' ? 'Timed out' : 'Request failed',
          errorMessage: mapped.message,
        };
      }
    })
  );

  const unconfiguredVotes: AiVoteRecord[] = unconfigured.map((id) => ({
    providerId: id,
    providerName: providerName(id),
    modelId: resolveModelId(id, config),
    status: 'unconfigured',
    latencyMs: 0,
    summary: 'Missing Secret',
    errorMessage: 'Server Secret not configured.',
  }));

  const allVotes = [...results, ...unconfiguredVotes];
  const okVotes = results.filter((v) => v.status === 'ok' && v.stance);
  if (okVotes.length === 0) {
    return {
      errorStatus: 502,
      error: results[0]?.errorMessage || 'All selected AI providers failed to respond.',
      votes: allVotes,
    };
  }

  const counts = new Map<'Execute Long' | 'Execute Short' | 'Stand Aside', number>();
  okVotes.forEach((v) => {
    const s = v.stance as 'Execute Long' | 'Execute Short' | 'Stand Aside';
    counts.set(s, (counts.get(s) ?? 0) + 1);
  });

  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const topStance = sorted[0][0];
  const topCount = sorted[0][1];
  const tied = sorted.length > 1 && sorted[1][1] === topCount;
  const requested = allVotes.length;
  const required = getRequiredQuorum(config.quorumRule, requested);

  let finalStance: 'Execute Long' | 'Execute Short' | 'Stand Aside' = topStance;
  let consensusStatus: AiConsensusStatus = 'single';
  let dissentSummary = '';

  if (requested === 1) {
    consensusStatus = 'single';
  } else if (tied) {
    consensusStatus = 'split';
    if (config.tieBreaker === 'primary') {
      const primaryVote = okVotes.find((v) => v.providerId === config.primaryProviderId);
      finalStance = (primaryVote?.stance as 'Execute Long' | 'Execute Short' | 'Stand Aside') || 'Stand Aside';
      dissentSummary = `Split vote broken by primary brain (${providerName(config.primaryProviderId)}).`;
    } else {
      finalStance = 'Stand Aside';
      dissentSummary = `Split vote (${sorted.map(([s, c]) => `${c} ${s}`).join(' vs ')}) — defaulting to Stand Aside.`;
    }
  } else if (topCount < required) {
    consensusStatus = 'quorum_not_met';
    finalStance = 'Stand Aside';
    dissentSummary = `Quorum not met (${topCount}/${requested} aligned, need ${required}) — defaulting to Stand Aside.`;
  } else {
    consensusStatus = 'aligned';
    const dissenting = okVotes.filter((v) => v.stance !== topStance);
    if (dissenting.length > 0) {
      dissentSummary = `Dissent: ${dissenting.map((v) => `${v.providerName} (${v.stance})`).join(', ')}.`;
    }
  }

  const anchor = okVotes.find((v) => v.stance === finalStance) || okVotes[0];
  const ratio: AiAgreementRatio = {
    aligned: topStance === finalStance ? topCount : okVotes.filter((v) => v.stance === finalStance).length,
    responded: okVotes.length,
    requested,
  };

  return {
    data: {
      stance: finalStance,
      summary: anchor.summary,
      trapWarning: anchor.detail || 'Monitor cross-pillar divergence before sizing up.',
      consensusStatus,
      agreementRatio: ratio,
      dissentSummary: dissentSummary || undefined,
      providerSummary: formatProviderSummary(config.mode, ratio, okVotes),
      votes: allVotes,
      createdAtIso: new Date().toISOString(),
    },
  };
}

