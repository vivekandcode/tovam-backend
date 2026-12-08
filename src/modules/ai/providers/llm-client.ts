import { BadGatewayException } from '@nestjs/common';
import { AiApiFormat, AiProvider } from '../entities/ai-provider-config.entity';

export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlmMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: LlmToolCall[];
}

export interface LlmHttpLog {
  method: string;
  endpoint: string;
  requestHeaders: Record<string, string>;
  requestBody: unknown;
  responseStatus: number | null;
  responseHeaders: Headers | null;
  responseBody: unknown;
  durationMs: number;
  isSuccess: boolean;
  errorMessage: string | null;
}

export interface LlmCompletionRequest {
  provider: AiProvider;
  model: string;
  apiKey: string;
  baseUrl?: string | null;
  apiFormat?: AiApiFormat;
  systemPrompt: string;
  messages: LlmMessage[];
  tools: LlmToolDefinition[];
  onLog?: (log: LlmHttpLog) => unknown | Promise<unknown>;
}

export interface LlmCompletionResponse {
  text: string;
  toolCalls: LlmToolCall[];
}

export type FetchLike = typeof fetch;

export async function callLlmProvider(
  req: LlmCompletionRequest,
  fetchFn: FetchLike = fetch,
): Promise<LlmCompletionResponse> {
  if (req.apiFormat === AiApiFormat.GEMINI || req.provider === AiProvider.GEMINI) {
    return callGemini(req, fetchFn);
  }
  if (
    req.apiFormat === AiApiFormat.ANTHROPIC ||
    req.provider === AiProvider.ANTHROPIC
  ) {
    return callAnthropic(req, fetchFn);
  }
  return callOpenAi(req, fetchFn);
}

async function executeLoggedJsonFetch(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  providerLabel: string,
  fetchFn: FetchLike,
  onLog?: (log: LlmHttpLog) => unknown | Promise<unknown>,
): Promise<any> {
  const startedAt = Date.now();
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    const errMsg = error instanceof Error ? error.message : String(error);
    await onLog?.({
      method: 'POST',
      endpoint: url,
      requestHeaders: headers,
      requestBody: body,
      responseStatus: null,
      responseHeaders: null,
      responseBody: null,
      durationMs,
      isSuccess: false,
      errorMessage: errMsg,
    });
    throw error;
  }

  const durationMs = Date.now() - startedAt;
  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  const errorMessage = !res.ok
    ? data?.error?.message ||
      data?.message ||
      `HTTP ${res.status} from ${providerLabel}`
    : null;

  await onLog?.({
    method: 'POST',
    endpoint: url,
    requestHeaders: headers,
    requestBody: body,
    responseStatus: res.status,
    responseHeaders: res.headers,
    responseBody: data,
    durationMs,
    isSuccess: res.ok,
    errorMessage,
  });

  if (!res.ok) {
    throw new BadGatewayException(`${providerLabel} API error: ${errorMessage}`);
  }
  return data;
}

async function callOpenAi(
  req: LlmCompletionRequest,
  fetchFn: FetchLike,
): Promise<LlmCompletionResponse> {
  const messages: any[] = [{ role: 'system', content: req.systemPrompt }];

  for (const msg of req.messages) {
    if (msg.role === 'tool') {
      messages.push({
        role: 'tool',
        tool_call_id: msg.toolCallId,
        content: msg.content,
      });
    } else if (msg.role === 'assistant' && msg.toolCalls?.length) {
      messages.push({
        role: 'assistant',
        content: msg.content || null,
        tool_calls: msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.arguments),
          },
        })),
      });
    } else {
      messages.push({ role: msg.role, content: msg.content });
    }
  }

  const baseUrl = (req.baseUrl?.trim() || 'https://api.openai.com/v1').replace(
    /\/+$/,
    '',
  );
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${req.apiKey}`,
  };
  const body = {
    model: req.model,
    messages,
    ...(req.tools.length
      ? {
          tools: req.tools.map((t) => ({
            type: 'function',
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            },
          })),
        }
      : {}),
  };
  const data = await executeLoggedJsonFetch(
    `${baseUrl}/chat/completions`,
    headers,
    body,
    'OpenAI',
    fetchFn,
    req.onLog,
  );
  const choice = data?.choices?.[0]?.message;
  const toolCalls: LlmToolCall[] = (choice?.tool_calls ?? []).map((tc: any) => ({
    id: tc.id,
    name: tc.function?.name,
    arguments: safeJsonParse(tc.function?.arguments),
  }));

  return {
    text: choice?.content ?? '',
    toolCalls,
  };
}

async function callGemini(
  req: LlmCompletionRequest,
  fetchFn: FetchLike,
): Promise<LlmCompletionResponse> {
  const contents: any[] = [];

  for (const msg of req.messages) {
    if (msg.role === 'tool') {
      contents.push({
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: msg.toolName,
              response: { result: safeJsonParse(msg.content) },
            },
          },
        ],
      });
    } else if (msg.role === 'assistant' && msg.toolCalls?.length) {
      contents.push({
        role: 'model',
        parts: msg.toolCalls.map((tc) => ({
          functionCall: {
            name: tc.name,
            args: tc.arguments,
          },
        })),
      });
    } else {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      });
    }
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:generateContent?key=${encodeURIComponent(req.apiKey)}`;
  const data = await executeLoggedJsonFetch(
    url,
    { 'Content-Type': 'application/json' },
    {
      systemInstruction: { parts: [{ text: req.systemPrompt }] },
      contents,
      ...(req.tools.length ? { tools: [{ functionDeclarations: req.tools }] } : {}),
    },
    'Gemini',
    fetchFn,
    req.onLog,
  );
  const parts: any[] = data?.candidates?.[0]?.content?.parts ?? [];
  const textParts: string[] = [];
  const toolCalls: LlmToolCall[] = [];

  for (const part of parts) {
    if (typeof part.text === 'string') {
      textParts.push(part.text);
    }
    if (part.functionCall) {
      toolCalls.push({
        id: `gemini_${toolCalls.length}_${Date.now()}`,
        name: part.functionCall.name,
        arguments: part.functionCall.args ?? {},
      });
    }
  }

  return {
    text: textParts.join('\n').trim(),
    toolCalls,
  };
}

async function callAnthropic(
  req: LlmCompletionRequest,
  fetchFn: FetchLike,
): Promise<LlmCompletionResponse> {
  const messages: any[] = [];

  for (const msg of req.messages) {
    if (msg.role === 'tool') {
      messages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: msg.toolCallId,
            content: msg.content,
          },
        ],
      });
    } else if (msg.role === 'assistant' && msg.toolCalls?.length) {
      const content: any[] = [];
      if (msg.content) {
        content.push({ type: 'text', text: msg.content });
      }
      for (const tc of msg.toolCalls) {
        content.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.name,
          input: tc.arguments,
        });
      }
      messages.push({ role: 'assistant', content });
    } else {
      messages.push({ role: msg.role, content: msg.content });
    }
  }

  const data = await executeLoggedJsonFetch(
    'https://api.anthropic.com/v1/messages',
    {
      'Content-Type': 'application/json',
      'x-api-key': req.apiKey,
      'anthropic-version': '2023-06-01',
    },
    {
      model: req.model,
      max_tokens: 2048,
      system: req.systemPrompt,
      messages,
      ...(req.tools.length
        ? {
            tools: req.tools.map((t) => ({
              name: t.name,
              description: t.description,
              input_schema: t.parameters,
            })),
          }
        : {}),
    },
    'Anthropic',
    fetchFn,
    req.onLog,
  );
  const blocks: any[] = data?.content ?? [];
  const textParts: string[] = [];
  const toolCalls: LlmToolCall[] = [];

  for (const block of blocks) {
    if (block.type === 'text' && typeof block.text === 'string') {
      textParts.push(block.text);
    }
    if (block.type === 'tool_use') {
      toolCalls.push({
        id: block.id,
        name: block.name,
        arguments: block.input ?? {},
      });
    }
  }

  return {
    text: textParts.join('\n').trim(),
    toolCalls,
  };
}

function safeJsonParse(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string') {
    return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  }
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : { value: parsed };
  } catch {
    return { raw };
  }
}

