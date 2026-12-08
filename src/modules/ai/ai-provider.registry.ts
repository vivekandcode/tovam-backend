import { AiApiFormat, AiProvider } from './entities/ai-provider-config.entity';

export interface AiProviderCapabilities {
  chat: boolean;
  tools: boolean;
  streaming: boolean;
}

export interface AiProviderMetadata {
  id: string;
  provider: AiProvider;
  name: string;
  defaultBaseUrl: string;
  apiFormat: AiApiFormat;
  supportedApiFormats: AiApiFormat[];
  supportsModelDiscovery: boolean;
  requiresApiKey: boolean;
  allowsCustomBaseUrl: boolean;
  allowsLocalhost: boolean;
  capabilities: AiProviderCapabilities;
}

const PROVIDER_REGISTRY: AiProviderMetadata[] = [
  {
    id: 'GEMINI',
    provider: AiProvider.GEMINI,
    name: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
    supportedApiFormats: [AiApiFormat.OPENAI_COMPATIBLE, AiApiFormat.GEMINI],
    supportsModelDiscovery: true,
    requiresApiKey: true,
    allowsCustomBaseUrl: true,
    allowsLocalhost: false,
    capabilities: { chat: true, tools: true, streaming: true },
  },
  {
    id: 'OPENAI',
    provider: AiProvider.OPENAI,
    name: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
    supportedApiFormats: [AiApiFormat.OPENAI_COMPATIBLE],
    supportsModelDiscovery: true,
    requiresApiKey: true,
    allowsCustomBaseUrl: true,
    allowsLocalhost: false,
    capabilities: { chat: true, tools: true, streaming: true },
  },
  {
    id: 'GROQ',
    provider: AiProvider.GROQ,
    name: 'Groq',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
    supportedApiFormats: [AiApiFormat.OPENAI_COMPATIBLE],
    supportsModelDiscovery: true,
    requiresApiKey: true,
    allowsCustomBaseUrl: true,
    allowsLocalhost: false,
    capabilities: { chat: true, tools: true, streaming: true },
  },
  {
    id: 'OPENROUTER',
    provider: AiProvider.OPENROUTER,
    name: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
    supportedApiFormats: [AiApiFormat.OPENAI_COMPATIBLE],
    supportsModelDiscovery: true,
    requiresApiKey: true,
    allowsCustomBaseUrl: true,
    allowsLocalhost: false,
    capabilities: { chat: true, tools: true, streaming: true },
  },
  {
    id: 'OLLAMA_CLOUD',
    provider: AiProvider.OLLAMA_CLOUD,
    name: 'Ollama Cloud',
    defaultBaseUrl: 'https://ollama.com/v1',
    apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
    supportedApiFormats: [AiApiFormat.OPENAI_COMPATIBLE],
    supportsModelDiscovery: true,
    requiresApiKey: true,
    allowsCustomBaseUrl: true,
    allowsLocalhost: false,
    capabilities: { chat: true, tools: true, streaming: true },
  },
  {
    id: 'OLLAMA_LOCAL',
    provider: AiProvider.OLLAMA_LOCAL,
    name: 'Ollama Local',
    defaultBaseUrl: 'http://localhost:11434/v1',
    apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
    supportedApiFormats: [AiApiFormat.OPENAI_COMPATIBLE],
    supportsModelDiscovery: true,
    requiresApiKey: false,
    allowsCustomBaseUrl: true,
    allowsLocalhost: true,
    capabilities: { chat: true, tools: true, streaming: true },
  },
];

export function listAiProviders(): AiProviderMetadata[] {
  return PROVIDER_REGISTRY;
}

export function normalizeProviderInput(value: unknown): AiProvider | unknown {
  if (typeof value !== 'string') return value;
  return value.trim().toLowerCase();
}

export function getProviderMetadata(
  provider: AiProvider | string,
): AiProviderMetadata | undefined {
  const normalized = String(provider).trim().toLowerCase();
  return PROVIDER_REGISTRY.find(
    (entry) =>
      entry.provider.toLowerCase() === normalized ||
      entry.id.toLowerCase() === normalized,
  );
}

