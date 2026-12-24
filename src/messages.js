/**
 * DSH request messages -> Qoder gateway message shapes.
 *
 * Qoder's gateway accepts an OpenAI-like history with one custom user shape
 * (`contents` parts) and structured assistant tool calls. This module maps DSH
 * content blocks to that wire form; it never performs network I/O itself.
 */

export function createChatBodyTemplate() {
  return {
    request_id: "",
    request_set_id: "",
    chat_record_id: "",
    stream: true,
    chat_task: "FREE_INPUT",
    chat_context: {
      extra: {
        modelConfig: { is_reasoning: false, key: "lite" },
        originalContent: { type: "text", text: "" },
      },
      text: { type: "text", text: "" },
    },
    session_id: "",
    source: 1,
    version: "3",
    aliyun_user_type: "personal_standard",
    session_type: "qodercli",
    agent_id: "agent_common",
    task_id: "common",
    model_config: { key: "lite", is_vl: false, is_reasoning: false, source: "system" },
    messages: [],
    business: { id: "", name: "hi", begin_at: 0 },
  };
}

export function applyModelConfig(body, { modelKey, isVl, isReasoning, userType }) {
  body.model_config.key = modelKey;
  body.model_config.is_vl = isVl === true;
  body.model_config.is_reasoning = isReasoning === true;
  body.chat_context.extra.modelConfig.key = modelKey;
  body.chat_context.extra.modelConfig.is_reasoning = isReasoning === true;
  body.aliyun_user_type = userType || "personal_standard";
}

function blankResponseMeta() {
  return {
    id: "",
    usage: {
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      completion_tokens_details: { reasoning_tokens: 0 },
      prompt_tokens_details: { cached_tokens: 0 },
    },
  };
}

function structuredMessage(role, text) {
  return {
    role,
    content: text,
    response_meta: blankResponseMeta(),
    reasoning_content_signature: "",
  };
}

function userMessage(text, imageUrls = []) {
  const contents = [];
  for (const url of imageUrls) contents.push({ type: "image_url", image_url: { url } });
  if (text.trim()) contents.push({ type: "text", text });
  if (contents.length === 0) contents.push({ type: "text", text: "" });
  return {
    role: "user",
    content: "",
    contents,
    response_meta: blankResponseMeta(),
    reasoning_content_signature: "",
  };
}

function textOf(blocks) {
  if (!Array.isArray(blocks)) return "";
  let out = "";
  for (const block of blocks) {
    if (block && block.type === "text" && typeof block.text === "string") out += block.text;
  }
  return out;
}

function latestToolCallNames(messages) {
  const names = new Map();
  for (const message of messages) {
    if (message?.role !== "assistant") continue;
    for (const block of Array.isArray(message.content) ? message.content : []) {
      if (block?.type === "tool-call" && block.id && block.name) names.set(String(block.id), String(block.name));
    }
  }
  return names;
}

/**
 * Convert request messages in order.
 * @param {readonly object[]} messages DSH request messages.
 * @param {{system?:string, signal?:AbortSignal, resolveImage?:(attachment:object, signal?:AbortSignal)=>Promise<string>}} options
 * @returns {Promise<object[]>} Qoder messages.
 */
export async function buildQoderMessages(messages, options = {}) {
  const { system, signal, resolveImage } = options;
  const out = [];
  if (typeof system === "string" && system.trim()) out.push(structuredMessage("system", system));
  const toolNames = latestToolCallNames(messages);
  // Tool-call blocks without a name are omitted from the assistant message below.
  // Their tool results then have no matching call, and Qoder rejects an orphaned
  // role:"tool" message with HTTP 400 provider_error. Track the ids of the calls
  // that actually survive conversion so orphaned results can be dropped.
  const convertedToolCallIds = new Set();

  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    const role = message.role;
    const blocks = Array.isArray(message.content) ? message.content : [];
    if (role === "system" || role === "developer") {
      const text = textOf(blocks);
      if (text.trim()) out.push(structuredMessage("system", text));
      continue;
    }
    if (role === "user") {
      const imageUrls = [];
      let text = "";
      for (const block of blocks) {
        if (!block || typeof block !== "object") continue;
        if (block.type === "text" && typeof block.text === "string") text += block.text;
        else if (block.type === "image") {
          if (block.offloaded) {
            text += `[image omitted to fit request limits: ${block.attachment?.name ?? block.attachment?.mediaType ?? "image"}]`;
            continue;
          }
          if (typeof resolveImage !== "function") throw new Error("Qoder image input is unavailable: no attachment resolver");
          imageUrls.push(await resolveImage(block.attachment, signal));
        }
        // File blocks are projected to text by the DSH runtime before an adapter sees them.
      }
      if (!text.trim() && imageUrls.length === 0 && !blocks.some((block) => block?.type === "image")) continue;
      out.push(userMessage(text, imageUrls));
      continue;
    }
    if (role === "assistant") {
      const text = textOf(blocks);
      const toolCalls = [];
      for (const block of blocks) {
        if (block?.type !== "tool-call") continue;
        const id = typeof block.id === "string" && block.id ? block.id : "";
        const name = typeof block.name === "string" ? block.name : "";
        if (!name) continue;
        toolCalls.push({
          id: id || `call-${toolCalls.length}`,
          type: "function",
          function: { name, arguments: typeof block.arguments === "string" ? block.arguments : "{}" },
        });
      }
      for (const call of toolCalls) convertedToolCallIds.add(call.id);
      if (toolCalls.length > 0) {
        const messageOut = structuredMessage("assistant", text);
        messageOut.tool_calls = toolCalls;
        out.push(messageOut);
      } else if (text.trim()) {
        out.push(structuredMessage("assistant", text));
      }
      continue;
    }
    if (role === "tool") {
      const callId = String(message.toolCallId ?? message.source?.callId ?? "");
      if (!callId || !convertedToolCallIds.has(callId)) continue;
      let text = textOf(blocks);
      const imageUrls = [];
      for (const block of blocks) {
        if (!block || typeof block !== "object" || block.type !== "image") continue;
        if (block.offloaded) {
          text += `\n[image omitted to fit request limits: ${block.attachment?.name ?? block.attachment?.mediaType ?? "image"}]`;
          continue;
        }
        if (typeof resolveImage !== "function") throw new Error("Qoder image input is unavailable: no attachment resolver");
        imageUrls.push(await resolveImage(block.attachment, signal));
      }
      const messageOut = structuredMessage("tool", text);
      if (imageUrls.length > 0) {
        messageOut.contents = imageUrls.map((url) => ({ type: "image_url", image_url: { url } }));
      }
      const name = toolNames.get(callId);
      if (name) messageOut.name = name;
      messageOut.tool_call_id = callId;
      out.push(messageOut);
    }
  }
  return out;
}

/** Extract the last user text for the request's business label. */
export function latestUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.role !== "user") continue;
    const text = textOf(message.content);
    if (text.trim()) return text;
  }
  return "";
}

/** Convert DSH tool schemas to the OpenAI-shaped definitions the gateway expects. */
export function toolDefinitions(tools) {
  if (!Array.isArray(tools)) return [];
  return tools
    .filter((tool) => tool && typeof tool.name === "string" && tool.name !== "")
    .map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: typeof tool.description === "string" ? tool.description : "",
        parameters: tool.parameters && typeof tool.parameters === "object" ? tool.parameters : { type: "object", properties: {} },
      },
    }));
}
