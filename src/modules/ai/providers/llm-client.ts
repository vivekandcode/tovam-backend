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

export const DEFAULT_LLM_RESPONSE_TIMEOUT_MS = 10_000;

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
  onTextDelta?: (delta: string) => void | Promise<void>;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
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

export async function callLlmProviderStream(
  req: LlmCompletionRequest,
  fetchFn: FetchLike = fetch,
): Promise<LlmCompletionResponse> {
  if (req.apiFormat === AiApiFormat.GEMINI || req.provider === AiProvider.GEMINI) {
    return callGeminiStream(req, fetchFn);
  }
  if (
    req.apiFormat === AiApiFormat.ANTHROPIC ||
    req.provider === AiProvider.ANTHROPIC
  ) {
    return callAnthropicStream(req, fetchFn);
  }
  return callOpenAiStream(req, fetchFn);
}

function createTimeoutController(
  timeoutMs: number,
  externalSignal?: AbortSignal,
) {
  const controller = new AbortController();
  let timedOut = false;
  const effectiveMs = timeoutMs > 0 ? timeoutMs : DEFAULT_LLM_RESPONSE_TIMEOUT_MS;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(
      new Error(`Provider request timed out after ${effectiveMs}ms`),
    );
  }, effectiveMs);

  const onExternalAbort = () => {
    controller.abort(
      externalSignal?.reason ?? new Error('Request cancelled by user'),
    );
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    clear: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
    isTimedOut: () => timedOut,
    timeoutMessage: `Provider request timed out after ${effectiveMs}ms`,
  };
}

async function openLoggedStreamFetch(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  providerLabel: string,
  fetchFn: FetchLike,
  onLog?: (log: LlmHttpLog) => unknown | Promise<unknown>,
  timeoutMs = DEFAULT_LLM_RESPONSE_TIMEOUT_MS,
  abortSignal?: AbortSignal,
): Promise<{
  res: Response;
  startedAt: number;
  timeout: ReturnType<typeof createTimeoutController>;
}> {
  const startedAt = Date.now();
  const timeout = createTimeoutController(timeoutMs, abortSignal);
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: timeout.signal,
    });
  } catch (error) {
    timeout.clear();
    const durationMs = Date.now() - startedAt;
    const errMsg = timeout.isTimedOut()
      ? timeout.timeoutMessage
      : error instanceof Error
        ? error.message
        : String(error);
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
    if (timeout.isTimedOut()) {
      throw new BadGatewayException(`${providerLabel} API error: ${errMsg}`);
    }
    throw error;
  }

  if (!res.ok) {
    timeout.clear();
    const durationMs = Date.now() - startedAt;
    const text = await res.text().catch(() => '');
    let data: any;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    const errorMessage =
      data?.error?.message ||
      data?.message ||
      `HTTP ${res.status} from ${providerLabel}`;

    await onLog?.({
      method: 'POST',
      endpoint: url,
      requestHeaders: headers,
      requestBody: body,
      responseStatus: res.status,
      responseHeaders: res.headers,
      responseBody: data,
      durationMs,
      isSuccess: false,
      errorMessage,
    });
    throw new BadGatewayException(`${providerLabel} API error: ${errorMessage}`);
  }

  return { res, startedAt, timeout };
}

async function consumeSseJsonStream(
  res: Response,
  onData: (payload: any) => void | Promise<void>,
  timeout?: ReturnType<typeof createTimeoutController>,
): Promise<void> {
  if (!res.body) {
    timeout?.clear();
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let clearedOnFirstChunk = false;

  const processLine = async (rawLine: string) => {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) return;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return;
    try {
      const parsed = JSON.parse(dataStr);
      await onData(parsed);
    } catch {
      // Ignore malformed SSE keepalive/partial lines
    }
  };

  const readWithAbort = (): Promise<ReadableStreamReadResult<Uint8Array>> => {
    if (!timeout) return reader.read();
    if (timeout.signal.aborted) {
      return Promise.reject(new Error(timeout.timeoutMessage));
    }
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        void reader.cancel().catch(() => undefined);
        reject(new Error(timeout.timeoutMessage));
      };
      timeout.signal.addEventListener('abort', onAbort, { once: true });
      reader.read().then(
        (result) => {
          timeout.signal.removeEventListener('abort', onAbort);
          resolve(result);
        },
        (err) => {
          timeout.signal.removeEventListener('abort', onAbort);
          reject(err);
        },
      );
    });
  };

  try {
    while (true) {
      const { done, value } = await readWithAbort();
      if (!clearedOnFirstChunk) {
        clearedOnFirstChunk = true;
        timeout?.clear();
      }
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        await processLine(line);
      }
    }
    if (buffer.trim()) {
      await processLine(buffer);
    }
  } finally {
    timeout?.clear();
  }
}

async function executeLoggedJsonFetch(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  providerLabel: string,
  fetchFn: FetchLike,
  onLog?: (log: LlmHttpLog) => unknown | Promise<unknown>,
  timeoutMs = DEFAULT_LLM_RESPONSE_TIMEOUT_MS,
  abortSignal?: AbortSignal,
): Promise<any> {
  const startedAt = Date.now();
  const timeout = createTimeoutController(timeoutMs, abortSignal);
  let res: Response;
  let text: string;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: timeout.signal,
    });
    text = await res.text();
  } catch (error) {
    timeout.clear();
    const durationMs = Date.now() - startedAt;
    const errMsg = timeout.isTimedOut()
      ? timeout.timeoutMessage
      : error instanceof Error
        ? error.message
        : String(error);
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
    if (timeout.isTimedOut()) {
      throw new BadGatewayException(`${providerLabel} API error: ${errMsg}`);
    }
    throw error;
  } finally {
    timeout.clear();
  }

  const durationMs = Date.now() - startedAt;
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

function buildOpenAiPayload(req: LlmCompletionRequest, stream: boolean) {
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
    ...(stream ? { stream: true } : {}),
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

  return { url: `${baseUrl}/chat/completions`, headers, body };
}

async function callOpenAi(
  req: LlmCompletionRequest,
  fetchFn: FetchLike,
): Promise<LlmCompletionResponse> {
  const { url, headers, body } = buildOpenAiPayload(req, false);
  const data = await executeLoggedJsonFetch(
    url,
    headers,
    body,
    'OpenAI',
    fetchFn,
    req.onLog,
    req.timeoutMs,
    req.abortSignal,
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

async function callOpenAiStream(
  req: LlmCompletionRequest,
  fetchFn: FetchLike,
): Promise<LlmCompletionResponse> {
  const { url, headers, body } = buildOpenAiPayload(req, true);
  const { res, startedAt, timeout } = await openLoggedStreamFetch(
    url,
    headers,
    body,
    'OpenAI',
    fetchFn,
    req.onLog,
    req.timeoutMs,
    req.abortSignal,
  );

  let text = '';
  const toolCallMap = new Map<
    number,
    { id: string; name: string; argumentsRaw: string }
  >();

  await consumeSseJsonStream(
    res,
    async (chunk) => {
    const delta = chunk?.choices?.[0]?.delta;
    if (!delta) return;
    if (typeof delta.content === 'string' && delta.content.length > 0) {
      text += delta.content;
      await req.onTextDelta?.(delta.content);
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const idx = typeof tc.index === 'number' ? tc.index : 0;
        const current = toolCallMap.get(idx) ?? {
          id: tc.id || `call_${idx}_${Date.now()}`,
          name: '',
          argumentsRaw: '',
        };
        if (tc.id) current.id = tc.id;
        if (tc.function?.name) current.name += tc.function.name;
        if (typeof tc.function?.arguments === 'string') {
          current.argumentsRaw += tc.function.arguments;
        }
        toolCallMap.set(idx, current);
      }
    }
    },
    timeout,
  );

  const toolCalls: LlmToolCall[] = Array.from(toolCallMap.entries())
    .sort(([a], [b]) => a - b)
    .map(([, tc]) => ({
      id: tc.id,
      name: tc.name,
      arguments: safeJsonParse(tc.argumentsRaw),
    }));

  await req.onLog?.({
    method: 'POST',
    endpoint: url,
    requestHeaders: headers,
    requestBody: body,
    responseStatus: res.status,
    responseHeaders: res.headers,
    responseBody: { streamed: true, text, toolCalls },
    durationMs: Date.now() - startedAt,
    isSuccess: true,
    errorMessage: null,
  });

  return { text, toolCalls };
}

function buildGeminiPayload(req: LlmCompletionRequest) {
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

  return {
    headers: { 'Content-Type': 'application/json' },
    body: {
      systemInstruction: { parts: [{ text: req.systemPrompt }] },
      contents,
      ...(req.tools.length ? { tools: [{ functionDeclarations: req.tools }] } : {}),
    },
  };
}

async function callGemini(
  req: LlmCompletionRequest,
  fetchFn: FetchLike,
): Promise<LlmCompletionResponse> {
  const { headers, body } = buildGeminiPayload(req);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:generateContent?key=${encodeURIComponent(req.apiKey)}`;
  const data = await executeLoggedJsonFetch(
    url,
    headers,
    body,
    'Gemini',
    fetchFn,
    req.onLog,
    req.timeoutMs,
    req.abortSignal,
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

async function callGeminiStream(
  req: LlmCompletionRequest,
  fetchFn: FetchLike,
): Promise<LlmCompletionResponse> {
  const { headers, body } = buildGeminiPayload(req);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(req.apiKey)}`;
  const { res, startedAt, timeout } = await openLoggedStreamFetch(
    url,
    headers,
    body,
    'Gemini',
    fetchFn,
    req.onLog,
    req.timeoutMs,
    req.abortSignal,
  );

  let text = '';
  const toolCalls: LlmToolCall[] = [];

  await consumeSseJsonStream(
    res,
    async (chunk) => {
    const parts: any[] = chunk?.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      if (typeof part.text === 'string' && part.text.length > 0) {
        text += part.text;
        await req.onTextDelta?.(part.text);
      }
      if (part.functionCall) {
        toolCalls.push({
          id: `gemini_${toolCalls.length}_${Date.now()}`,
          name: part.functionCall.name,
          arguments: part.functionCall.args ?? {},
        });
      }
    }
    },
    timeout,
  );

  await req.onLog?.({
    method: 'POST',
    endpoint: url,
    requestHeaders: headers,
    requestBody: body,
    responseStatus: res.status,
    responseHeaders: res.headers,
    responseBody: { streamed: true, text, toolCalls },
    durationMs: Date.now() - startedAt,
    isSuccess: true,
    errorMessage: null,
  });

  return { text: text.trim(), toolCalls };
}

function buildAnthropicPayload(req: LlmCompletionRequest, stream: boolean) {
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

  return {
    url: 'https://api.anthropic.com/v1/messages',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': req.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: {
      model: req.model,
      max_tokens: 2048,
      system: req.systemPrompt,
      messages,
      ...(stream ? { stream: true } : {}),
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
  };
}

async function callAnthropic(
  req: LlmCompletionRequest,
  fetchFn: FetchLike,
): Promise<LlmCompletionResponse> {
  const { url, headers, body } = buildAnthropicPayload(req, false);
  const data = await executeLoggedJsonFetch(
    url,
    headers,
    body,
    'Anthropic',
    fetchFn,
    req.onLog,
    req.timeoutMs,
    req.abortSignal,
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

async function callAnthropicStream(
  req: LlmCompletionRequest,
  fetchFn: FetchLike,
): Promise<LlmCompletionResponse> {
  const { url, headers, body } = buildAnthropicPayload(req, true);
  const { res, startedAt, timeout } = await openLoggedStreamFetch(
    url,
    headers,
    body,
    'Anthropic',
    fetchFn,
    req.onLog,
    req.timeoutMs,
    req.abortSignal,
  );

  let text = '';
  const activeToolBlocks = new Map<
    number,
    { id: string; name: string; inputJson: string }
  >();
  const toolCalls: LlmToolCall[] = [];

  await consumeSseJsonStream(
    res,
    async (event) => {
    if (
      event?.type === 'content_block_start' &&
      event.content_block?.type === 'tool_use'
    ) {
      const idx = typeof event.index === 'number' ? event.index : 0;
      activeToolBlocks.set(idx, {
        id: event.content_block.id || `anthropic_${idx}_${Date.now()}`,
        name: event.content_block.name || '',
        inputJson: '',
      });
      return;
    }

    if (event?.type === 'content_block_delta') {
      const delta = event.delta;
      if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
        text += delta.text;
        await req.onTextDelta?.(delta.text);
      } else if (
        delta?.type === 'input_json_delta' &&
        typeof delta.partial_json === 'string'
      ) {
        const idx = typeof event.index === 'number' ? event.index : 0;
        const block = activeToolBlocks.get(idx);
        if (block) {
          block.inputJson += delta.partial_json;
        }
      }
      return;
    }

    if (event?.type === 'content_block_stop') {
      const idx = typeof event.index === 'number' ? event.index : 0;
      const block = activeToolBlocks.get(idx);
      if (block) {
        toolCalls.push({
          id: block.id,
          name: block.name,
          arguments: safeJsonParse(block.inputJson),
        });
        activeToolBlocks.delete(idx);
      }
    }
    },
    timeout,
  );

  await req.onLog?.({
    method: 'POST',
    endpoint: url,
    requestHeaders: headers,
    requestBody: body,
    responseStatus: res.status,
    responseHeaders: res.headers,
    responseBody: { streamed: true, text, toolCalls },
    durationMs: Date.now() - startedAt,
    isSuccess: true,
    errorMessage: null,
  });

  return { text: text.trim(), toolCalls };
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

