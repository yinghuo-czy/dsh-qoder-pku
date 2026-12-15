/**
 * DSH LlmAdapter for one Qoder region (CN or Global).
 *
 * - model catalogue from the live upstream list, with a built-in fallback
 * - reasoning metadata from `thinking_config`, including an `off` option
 * - streaming translation from Qoder's SSE envelope to DSH StreamChunk
 * - per-model context budget / default thinking effort from plugin settings
 */
import { LlmAdapter, LlmError, attributionHeaders, offloadedImageText, projectOffloadedImages } from "@deepseek-ai/dsh-llm";
import { REGIONS } from "./upstream.js";
import { fallbackModels, parseLiveModels, toModelInfo, toResolvedModelInfo, withPreferences } from "./models.js";
import { buildQoderMessages, latestUserText, toolDefinitions } from "./messages.js";

const CATALOG_TTL_MS = 5 * 60 * 1000;
const CATALOG_RETRY_MS = 30 * 1000;
const IMAGE_TARGET = { width: 2048, height: 2048, maxImageBytes: 1024 * 1024, imageTargetBytes: 1024 * 1024 };

function textOfUsage(usage) {
  const readCount = (value) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined);
  const prompt = readCount(usage?.prompt_tokens);
  const completion = readCount(usage?.completion_tokens);
  const total = readCount(usage?.total_tokens);
  const details = usage?.prompt_tokens_details;
  const cached = readCount(details?.cached_tokens) ?? readCount(usage?.prompt_cache_hit_tokens) ?? readCount(usage?.cached_tokens);
  const reasoning = readCount(usage?.completion_tokens_details?.reasoning_tokens);
  if (prompt === undefined && completion === undefined && total === undefined) return undefined;
  const result = {
    inputTokens: Math.max(0, (prompt ?? 0) - (cached ?? 0)),
    outputTokens: completion ?? 0,
  };
  if (total !== undefined) result.totalTokens = total;
  else if (prompt !== undefined && completion !== undefined) result.totalTokens = prompt + completion;
  if (cached !== undefined) result.cacheReadTokens = cached;
  if (reasoning !== undefined) result.reasoningTokens = reasoning;
  return result;
}

function mapFinishReason(reason, hasToolCalls) {
  switch (reason) {
    case "tool_calls":
    case "tool_call":
      return { kind: "tool-calls" };
    case "length":
    case "max_tokens":
      return { kind: "max-tokens" };
    case "stop":
    case "end_turn":
      return hasToolCalls ? { kind: "tool-calls" } : { kind: "stop" };
    default:
      return hasToolCalls ? { kind: "tool-calls" } : { kind: "stop" };
  }
}

function mapError(error, signal) {
  if (signal?.aborted || error?.name === "AbortError" || error?.code === "ABORTED") {
    return new LlmError("Qoder request was aborted", "ABORTED", { cause: error });
  }
  if (error instanceof LlmError) return error;
  const status = Number.isInteger(error?.status) && error.status >= 100 && error.status <= 599 ? error.status : undefined;
  const options = {
    ...(status === undefined ? {} : { status }),
    ...(typeof error?.retryAfterMs === "number" && error.retryAfterMs > 0 ? { providerRetryAfterMs: error.retryAfterMs } : {}),
    cause: error,
  };
  const message = String(error?.message ?? error ?? "Qoder request failed");
  switch (error?.kind) {
    case "auth": return new LlmError(message, "AUTH", options);
    case "quota": return new LlmError(message, "QUOTA", options);
    case "content-policy": return new LlmError(message, "CONTENT_REFUSED", options);
    case "invalid-request":
      if (/context|too long|input.*(length|limit)|exceed.*(length|token)/i.test(message)) {
        return new LlmError(message, "CONTEXT_WINDOW_EXCEEDED", options);
      }
      return new LlmError(message, "INVALID_REQUEST", options);
    case "rate-limited": return new LlmError(message, "RATE_LIMIT", options);
    case "transient": return new LlmError(message, "SERVER", options);
    case "missing-credential": return new LlmError(message, "MISSING_CREDENTIAL", options);
    case "model-not-found": return new LlmError(message, "UNKNOWN_MODEL", options);
    default:
      if (status === 401 || status === 403) return new LlmError(message, "AUTH", options);
      if (status === 429) return new LlmError(message, "RATE_LIMIT", options);
      if (status === 400) return new LlmError(message, "INVALID_REQUEST", options);
      if (status !== undefined && status >= 500) return new LlmError(message, "SERVER", options);
      if (status === undefined && /JSON|stream|SSE/i.test(message)) return new LlmError(message, "MALFORMED_RESPONSE", options);
      return new LlmError(message, "SERVER", options);
  }
}

function contentHasOutput(message) {
  return message?.content?.some?.((block) => block && (block.type === "text") && /\S/.test(block.text ?? ""));
}

export class QoderAdapter extends LlmAdapter {
  /**
   * @param {{ctx:object, region:"cn"|"global", upstream:object, getRegionConfig:()=>object}} deps
   */
  constructor(deps) {
    super();
    this.ctx = deps.ctx;
    this.region = deps.region;
    this.regionInfo = REGIONS[deps.region];
    this.provider = this.regionInfo.provider;
    this.upstream = deps.upstream;
    this.getRegionConfig = deps.getRegionConfig;
    this.catalogCache = undefined;
    this.catalogAt = 0;
    this.catalogFailedAt = 0;
    this.catalogPromise = undefined;
  }

  providerInfo(provider) {
    return { id: provider, name: provider === this.provider ? this.regionInfo.label : provider };
  }

  async catalog(force = false) {
    const now = Date.now();
    if (!force && this.catalogCache && now - this.catalogAt < CATALOG_TTL_MS) return this.catalogCache;
    if (!force && this.catalogPromise) return this.catalogPromise;
    if (!force && !this.catalogCache && this.catalogFailedAt && now - this.catalogFailedAt < CATALOG_RETRY_MS) {
      this.catalogCache = fallbackModels(this.region);
      return this.catalogCache;
    }
    const pending = (async () => {
      try {
        const credential = await this.upstream.resolveCredential();
        const raw = await this.upstream.fetchModels(credential);
        const models = parseLiveModels(raw, this.region);
        if (models.length === 0) throw new Error("Qoder model list was empty");
        this.catalogCache = models;
        this.catalogAt = Date.now();
        this.catalogFailedAt = 0;
      } catch (error) {
        this.catalogCache = fallbackModels(this.region);
        this.catalogFailedAt = Date.now();
        this.catalogAt = 0;
        if (typeof this.ctx?.logger?.warn === "function") {
          this.ctx.logger.warn(`[dsh-qoder-pku] model catalogue refresh failed, using fallback: ${String(error?.message ?? error).slice(0, 160)}`);
        }
      } finally {
        this.catalogPromise = undefined;
      }
      return this.catalogCache;
    })();
    this.catalogPromise = pending;
    return pending;
  }

  async modelsWithPrefs(signal, force = false) {
    if (signal?.aborted) throw mapError(Object.assign(new Error("aborted"), { name: "AbortError" }), signal);
    const models = await this.catalog(force);
    const prefs = this.getRegionConfig() ?? {};
    return models.map((model) => withPreferences(model, prefs));
  }

  async findModel(modelKey, signal) {
    let models = await this.catalog(false);
    let model = models.find((entry) => entry.key === modelKey);
    if (!model) {
      models = await this.catalog(true);
      model = models.find((entry) => entry.key === modelKey);
    }
    return model ? withPreferences(model, this.getRegionConfig() ?? {}) : undefined;
  }

  async listModels(provider) {
    if (provider !== this.provider) return [];
    const models = await this.catalog(false);
    return models.map((model) => ({ provider: this.provider, ...toModelInfo(model) }));
  }

  async resolveModel(provider, modelKey, signal) {
    if (provider !== this.provider) throw new LlmError(`Unknown provider ${provider}`, "UNKNOWN_MODEL");
    if (signal?.aborted) throw new LlmError("Request aborted", "ABORTED");
    let model;
    try {
      model = await this.findModel(modelKey, signal);
    } catch (error) {
      throw mapError(error, signal);
    }
    if (!model) {
      return { provider: this.provider, id: modelKey, name: modelKey, inputModalities: ["text"] };
    }
    const resolved = toResolvedModelInfo(model);
    return { provider: this.provider, ...resolved };
  }

  imageResolver() {
    const store = this.ctx?.get?.("attachments") ?? this.ctx?.attachments;
    if (!store || typeof store.readImageRequest !== "function") return undefined;
    return async (ref, signal) => {
      try {
        const image = await store.readImageRequest(ref, IMAGE_TARGET, signal);
        const bytes = image?.data instanceof Uint8Array ? image.data : Buffer.from(image?.data ?? []);
        const mediaType = typeof image?.mediaType === "string" && image.mediaType ? image.mediaType : (ref?.mediaType ?? "image/png");
        return `data:${mediaType};base64,${Buffer.from(bytes).toString("base64")}`;
      } catch (error) {
        if (signal?.aborted) throw error;
        throw new LlmError(`Qoder could not read an image attachment: ${String(error?.message ?? error).slice(0, 160)}`, "UNSUPPORTED_CONTENT", { cause: error });
      }
    };
  }

  async *stream(options) {
    const signal = options.signal;
    let sawFinishReason = false;
    let sawDone = false;
    let hasToolCalls = false;
    let meaningful = false;
    let toolCallsAny = false;
    let usage;
    let outputBlocks = [];
    const openBlocks = new Map();
    let nextIndex = 0;
    const toolStates = new Map();
    let finishReason;

    const startBlock = (blockType) => {
      const index = nextIndex;
      nextIndex += 1;
      openBlocks.set(index, { blockType, text: "", toolCallId: undefined, toolCallName: "", arguments: "" });
      return index;
    };
    const closeBlocks = function* () {
      const indexes = [...openBlocks.keys()].sort((a, b) => a - b);
      for (const index of indexes) {
        const block = openBlocks.get(index);
        let content;
        if (block.blockType === "reasoning") content = { type: "reasoning", text: block.text };
        else if (block.blockType === "text") content = { type: "text", text: block.text };
        else content = { type: "tool-call", id: block.toolCallId ?? `call-${index}`, name: block.toolCallName ?? "", arguments: block.arguments };
        openBlocks.delete(index);
        yield { type: "block-end", index, block: content };
      }
    };

    try {
      if (options.provider !== this.provider) throw new LlmError(`Unknown provider ${options.provider}`, "UNKNOWN_MODEL");
      const model = await this.findModel(options.model, signal);
      const supportsThinking = model?.supportsThinking === true;
      let isReasoning = false;
      let reasoningEffort;
      if (options.reasoningEffort === "off") {
        if (supportsThinking && !model?.canDisableThinking) {
          throw new LlmError(`Qoder model ${options.model} cannot disable thinking`, "UNSUPPORTED_REASONING_EFFORT");
        }
        isReasoning = false;
      } else if (options.reasoningEffort !== undefined) {
        if (!model || !supportsThinking || !model.thinkingEfforts.includes(options.reasoningEffort)) {
          throw new LlmError(`Qoder model ${options.model} does not support reasoning effort "${options.reasoningEffort}"`, "UNSUPPORTED_REASONING_EFFORT");
        }
        isReasoning = true;
        reasoningEffort = options.reasoningEffort;
      } else if (supportsThinking) {
        const preferred = model?.defaultThinkingEffort;
        if (preferred === "off") {
          isReasoning = false;
        } else {
          isReasoning = true;
          if (typeof preferred === "string" && model.thinkingEfforts.includes(preferred)) reasoningEffort = preferred;
        }
      }
      if (options.model && !model) {
        // Unknown model ids are still forwarded (the gateway may know models whose
        // listing failed), but without thinking metadata.
        isReasoning = false;
        reasoningEffort = undefined;
      }

      const requestMessages = projectOffloadedImages(options.messages ?? [], (ref) => offloadedImageText(ref, undefined));
      const resolveImage = this.imageResolver();
      let messages;
      try {
        messages = await buildQoderMessages(requestMessages, { system: options.system, signal, resolveImage });
      } catch (error) {
        if (error instanceof LlmError) throw error;
        if (signal?.aborted) throw error;
        throw new LlmError(`Qoder message conversion failed: ${String(error?.message ?? error).slice(0, 160)}`, "UNSUPPORTED_CONTENT", { cause: error });
      }
      if (messages.length === 0) throw new LlmError("Qoder request has no usable messages", "INVALID_REQUEST");
      const tools = toolDefinitions(options.tools);
      const prompt = latestUserText(requestMessages);
      const credential = await this.upstream.resolveCredential();
      const isVl = model?.supportsImages === true;

      for await (const event of this.upstream.streamChat(credential, {
        modelKey: options.model,
        isVl,
        isReasoning,
        reasoningEffort,
        messages,
        tools,
        prompt,
        sessionId: options.sessionId,
        signal,
      })) {
        if (signal?.aborted) throw new LlmError("Qoder request was aborted", "ABORTED");
        if (event.done) {
          sawDone = true;
          continue;
        }
        if (event.reasoningContent) {
          meaningful = true;
          let index = openBlocks.size ? [...openBlocks.keys()].find((key) => openBlocks.get(key).blockType === "reasoning") : undefined;
          if (index === undefined) {
            index = startBlock("reasoning");
            yield { type: "block-start", index, blockType: "reasoning" };
          }
          const state = openBlocks.get(index);
          state.text += event.reasoningContent;
          yield { type: "reasoning-delta", index, text: event.reasoningContent };
        }
        if (event.content) {
          meaningful = true;
          let index = [...openBlocks.keys()].find((key) => openBlocks.get(key).blockType === "text");
          if (index === undefined) {
            index = startBlock("text");
            yield { type: "block-start", index, blockType: "text" };
          }
          const state = openBlocks.get(index);
          state.text += event.content;
          yield { type: "text-delta", index, text: event.content };
        }
        if (event.toolCalls) {
          toolCallsAny = true;
          hasToolCalls = true;
          meaningful = true;
          for (let position = 0; position < event.toolCalls.length; position += 1) {
            const raw = event.toolCalls[position];
            if (!raw || typeof raw !== "object") continue;
            const callIndex = Number.isInteger(raw.index) ? raw.index : position;
            let state = toolStates.get(callIndex);
            if (!state) {
              const blockIndex = startBlock("tool-call");
              state = { blockIndex, id: typeof raw.id === "string" && raw.id ? raw.id : `call-${callIndex}`, name: "", arguments: "", started: false };
              toolStates.set(callIndex, state);
              const block = openBlocks.get(blockIndex);
              block.toolCallId = state.id;
            }
            const fn = raw.function && typeof raw.function === "object" ? raw.function : {};
            if (typeof raw.id === "string" && raw.id) state.id = raw.id;
            if (typeof fn.name === "string" && fn.name) state.name = fn.name;
            const argsDelta = typeof fn.arguments === "string" ? fn.arguments : "";
            state.arguments += argsDelta;
            const block = openBlocks.get(state.blockIndex);
            block.toolCallId = state.id;
            block.toolCallName = state.name;
            block.arguments = state.arguments;
            if (!state.started) {
              state.started = true;
              yield { type: "block-start", index: state.blockIndex, blockType: "tool-call" };
            }
            const delta = { type: "tool-call-delta", index: state.blockIndex, id: state.id, argumentsDelta: argsDelta };
            if (state.name) delta.name = state.name;
            yield delta;
          }
        }
        if (event.finishReason) {
          sawFinishReason = true;
          finishReason ??= event.finishReason;
        }
        if (event.usage) {
          const parsed = textOfUsage(event.usage);
          if (parsed) usage = parsed;
        }
      }
      if (!sawFinishReason && !sawDone) {
        throw new LlmError("Qoder stream closed before completion", "STREAM_CLOSED");
      }
      if (!meaningful) throw new LlmError("Qoder returned no content", "EMPTY_RESPONSE");
      for (const chunk of closeBlocks()) yield chunk;
      if (usage) yield { type: "usage", usage };
      yield { type: "finish", reason: mapFinishReason(finishReason, hasToolCalls) };
    } catch (error) {
      throw mapError(error, signal);
    }
  }
}
