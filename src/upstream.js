/**
 * Qoder upstream client: cosy session exchange, signed Bearer requests, chat
 * SSE parsing, model catalogue, and usage.
 *
 * All provider HTTP requests merge `attributionHeaders()` from the caller so
 * every request carries the harness user agent.
 */
import { buildPayloadB64, composeBearer, cosyEncode, currentRfc1123Date, deriveFingerprint, newCosySession, pathSigFrom, signLegacy, signRequest } from "./cosy.js";

export const REGIONS = {
  cn: {
    key: "cn", provider: "qoder", label: "Qoder", envPat: "QODERCN_PERSONAL_ACCESS_TOKEN",
    gateway: "https://gateway.qoder.com.cn", openapi: "https://openapi.qoder.com.cn",
    chatPath: "/algo/api/v2/service/pro/sse/agent_chat_generation?FetchKeys=llm_model_result&AgentId=agent_common&Encode=1",
    modelsPath: "/algo/api/v2/model/list?Encode=1",
    jobTokenPath: "/algo/api/v3/user/jobToken?Encode=1",
  },
  global: {
    key: "global", provider: "qoder-global", label: "Qoder Global", envPat: "QODER_PERSONAL_ACCESS_TOKEN",
    gateway: "https://api1.qoder.sh", openapi: "https://openapi.qoder.sh",
    chatPath: "/algo/api/v2/service/pro/sse/agent_chat_generation?FetchKeys=llm_model_result&AgentId=agent_common&Encode=1",
    modelsPath: "/algo/api/v2/model/list?Encode=1",
    jobTokenPath: "/algo/api/v3/user/jobToken?Encode=1",
  },
};

const MAX_CODE_NESTING = 6;
const MAX_RETRY_AFTER_MS = 3600000;
const COSY_CLIENT_TYPE = "10";
const COSY_VERSION_HEADER = "1.1.69";
const QUOTA_CODES = new Set(["110", "112", "113", "115", "116", "117", "118", "119", "122", "144", "147", "402", "6004"]);
const REQUEST_CODES = new Set(["416", "430", "80411", "80412"]);
const TRANSIENT_CODES = new Set(["500", "10408", "10500", "10605"]);

export class QoderError extends Error {
  constructor(kind, message, status = 0, code, retryAfterMs) {
    super(message);
    this.name = "QoderError";
    this.kind = kind;
    this.status = status;
    this.code = code;
    if (typeof retryAfterMs === "number" && retryAfterMs > 0) this.retryAfterMs = retryAfterMs;
  }
}

function truncate(value, max) {
  const text = String(value ?? "");
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function envelopeRecords(detail) {
  const records = [];
  let current = detail;
  for (let depth = 0; depth < MAX_CODE_NESTING; depth += 1) {
    let record;
    if (typeof current === "string") {
      const text = current.trim();
      if (!text.startsWith("{")) break;
      record = parseJson(text);
    } else if (current && typeof current === "object" && !Array.isArray(current)) record = current;
    if (!record || typeof record !== "object" || Array.isArray(record)) break;
    records.push(record);
    current = record.message;
  }
  return records;
}

function classifyBusinessCode(code) {
  if (code === "105") return "auth";
  if (QUOTA_CODES.has(code)) return "quota";
  if (code === "406") return "content-policy";
  if (REQUEST_CODES.has(code)) return "invalid-request";
  if (TRANSIENT_CODES.has(code)) return "transient";
  return "unknown";
}

function deepestBusinessCode(detail) {
  let fallback;
  for (const record of envelopeRecords(detail)) {
    const raw = record.code;
    let code;
    if (typeof raw === "string" && raw !== "") code = raw;
    else if (typeof raw === "number" && Number.isInteger(raw)) code = String(raw);
    if (code === undefined) continue;
    if (classifyBusinessCode(code) !== "unknown") return code;
    if (fallback === undefined) fallback = code;
  }
  return fallback;
}

function classifyHttpStatus(status, detail) {
  if (/content|审核|敏感|policy|moderation/i.test(String(detail ?? ""))) return "content-policy";
  if (status === 401 || status === 403) return "auth";
  if (status === 413) return "payload-too-large";
  if (status === 429) return "rate-limited";
  if (status === 400) return "invalid-request";
  if (status === 418 || status >= 500) return "transient";
  return "unknown";
}

function classifyFailure(status, detail) {
  const code = deepestBusinessCode(detail);
  if (code !== undefined) {
    const byCode = classifyBusinessCode(code);
    if (byCode !== "unknown") return byCode;
  }
  return classifyHttpStatus(status, detail);
}

function retryAfterMsOf(detail, headers) {
  for (const record of envelopeRecords(detail)) {
    const seconds = record.retryAfterSeconds;
    if (typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0) {
      const ms = Math.round(seconds * 1000);
      if (ms <= MAX_RETRY_AFTER_MS) return ms;
    }
  }
  const header = headers?.get?.("retry-after");
  if (typeof header === "string" && header.trim() !== "") {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds > 0) {
      const ms = Math.round(seconds * 1000);
      if (ms <= MAX_RETRY_AFTER_MS) return ms;
    }
  }
  return undefined;
}

function responseDetail(text) {
  const parsed = parseJson(text);
  if (parsed && typeof parsed === "object") {
    const message = typeof parsed.message === "string" ? parsed.message : "";
    const code = parsed.code === undefined ? "" : ` code=${String(parsed.code)}`;
    return `${message || truncate(text, 300)}${code}`;
  }
  return truncate(text, 300);
}

function failureOf(status, text, headers) {
  const detail = responseDetail(text);
  return new QoderError(
    classifyFailure(status, text),
    `Qoder upstream error${status ? ` (HTTP ${status})` : ""}: ${truncate(detail, 300)}`,
    status,
    deepestBusinessCode(text),
    retryAfterMsOf(text, headers),
  );
}

function parseTime(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value < 1e12 ? value * 1000 : value;
  if (typeof value === "string" && value !== "") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function readPatFromRecord(record) {
  if (!record || typeof record !== "object") return "";
  if (record.kind === "grant" && record.payload && typeof record.payload === "object") {
    const pat = record.payload.pat ?? record.payload.token ?? record.payload.personalToken;
    return typeof pat === "string" ? pat.trim() : "";
  }
  if (record.kind === "api-key" && typeof record.key === "string") return record.key.trim();
  if (typeof record.pat === "string") return record.pat.trim();
  return "";
}

function credentialKindOf(token) {
  if (token.startsWith("dt-")) return "desktop";
  if (token.startsWith("drt-")) return "desktop";
  return "pat";
}

/** Parse the usage response (both the `qoderUsage` envelope and the flat shape). */
export function parseUsage(data) {
  const source = data && typeof data === "object" && data.qoderUsage ? data.qoderUsage : data;
  if (!source || typeof source !== "object") return {};
  const bucket = (value) => {
    if (!value || typeof value !== "object") return undefined;
    return {
      total: typeof value.total === "number" ? value.total : undefined,
      used: typeof value.used === "number" ? value.used : undefined,
      remaining: typeof value.remaining === "number" ? value.remaining : undefined,
      percentage: typeof value.percentage === "number" ? value.percentage : undefined,
      unit: typeof value.unit === "string" ? value.unit : undefined,
    };
  };
  const userQuota = bucket(source.userQuota);
  const addOnQuota = bucket(source.addOnQuota);
  const org = bucket(source.orgResourcePackage);
  if (org) {
    org.cap = typeof source.orgResourcePackage.cap === "number" ? source.orgResourcePackage.cap : undefined;
    org.available = source.orgResourcePackage.available === true;
  }
  const dedicated = readDedicatedPackages(source.dedicatedResourcePackages);
  const credits = creditsOf({ userQuota, addOnQuota, org });
  return {
    displayMode: typeof source.displayMode === "string" ? source.displayMode
      : typeof data.displayMode === "string" ? data.displayMode : undefined,
    usageType: typeof source.usageType === "string" ? source.usageType : undefined,
    userType: typeof source.userType === "string" ? source.userType : undefined,
    expiresAt: typeof source.expiresAt === "number" ? source.expiresAt : undefined,
    refreshAt: typeof source.refreshAt === "number" ? source.refreshAt : undefined,
    isQuotaExceeded: source.isQuotaExceeded === true,
    ...(userQuota ? { userQuota } : {}),
    ...(addOnQuota ? { addOnQuota } : {}),
    ...(org ? { orgResourcePackage: org } : {}),
    ...(dedicated.length > 0 ? { dedicatedResourcePackages: dedicated } : {}),
    ...(credits ? { credits } : {}),
  };
}

/**
 * Available credits are the sum of each package's remaining headroom, the same
 * way the Qoder desktop shows them: base quota (total - used), add-on quota,
 * and the organization resource package (cap - used). `userQuota.remaining` is
 * only the base bucket and can be 0 while the org package still has credits.
 * Dedicated packages are model-specific and deliberately excluded.
 */
function creditsOf({ userQuota, addOnQuota, org }) {
  const packages = [];
  let remaining = 0;
  let total = 0;
  const add = (packageName, left, size) => {
    if (!(size > 0)) return;
    remaining += left;
    total += size;
    packages.push({ packageName, remaining: left, total: size });
  };
  if (userQuota && typeof userQuota.total === "number") {
    add("base", Math.max(userQuota.total - (userQuota.used ?? 0), 0), userQuota.total);
  }
  if (addOnQuota && typeof addOnQuota.total === "number") {
    add("addon", Math.max(addOnQuota.total - (addOnQuota.used ?? 0), 0), addOnQuota.total);
  }
  if (org && typeof org.cap === "number") {
    add("org", Math.max(org.cap - (org.used ?? 0), 0), org.cap);
  }
  if (packages.length === 0) return undefined;
  return {
    remaining,
    total,
    packages,
  };
}

function readDedicatedPackages(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    if (item.available === false) continue;
    if (typeof item.status === "string" && item.status !== "QUOTA_DETAIL_STATUS_ACTIVE") continue;
    out.push({
      id: typeof item.id === "string" && item.id !== "" ? item.id : typeof item.name === "string" ? item.name : "",
      ...(labelOf(item.displayLabels, "title") ? { title: labelOf(item.displayLabels, "title") } : {}),
      ...(labelOf(item.displayLabels, "description") ? { description: labelOf(item.displayLabels, "description") } : {}),
      remaining: typeof item.remaining === "number" && Number.isFinite(item.remaining) ? Math.max(item.remaining, 0) : undefined,
      total: typeof item.total === "number" ? item.total : undefined,
      expiresAtMs: typeof item.expiresAt === "number" ? item.expiresAt : undefined,
      ...(typeof item.status === "string" ? { status: item.status } : {}),
    });
  }
  return out;
}

/** Read one bilingual label out of `displayLabels[]`; falls back to `value`. */
function labelOf(labels, dimension) {
  if (!Array.isArray(labels)) return undefined;
  for (const row of labels) {
    if (!row || typeof row !== "object" || row.dimension !== dimension) continue;
    const i18n = row.valueI18n && typeof row.valueI18n === "object" ? row.valueI18n : {};
    const plain = typeof row.value === "string" && row.value.trim() !== "" ? row.value.trim() : undefined;
    const zhRaw = typeof i18n["zh-CN"] === "string" ? i18n["zh-CN"] : typeof i18n.zh === "string" ? i18n.zh : undefined;
    const enRaw = typeof i18n["en-US"] === "string" ? i18n["en-US"] : typeof i18n.en === "string" ? i18n.en : undefined;
    const zh = zhRaw?.trim() ? zhRaw.trim() : undefined;
    const en = enRaw?.trim() ? enRaw.trim() : undefined;
    if (zh === undefined && en === undefined && plain === undefined) return undefined;
    return {
      ...(zh ?? plain ? { zh: zh ?? plain } : {}),
      ...(en ?? plain ? { en: en ?? plain } : {}),
    };
  }
  return undefined;
}

export class QoderUpstream {
  /**
   * @param {"cn"|"global"} region
   * @param {{attribution?:()=>Record<string,string>, logger?:{warn?:Function,info?:Function}, credentials?:object}} deps
   */
  constructor(region, deps = {}) {
    this.region = region;
    this.regionInfo = REGIONS[region];
    this.attribution = typeof deps.attribution === "function" ? deps.attribution : () => ({});
    this.logger = deps.logger;
    this.credentials = deps.credentials;
    this.holders = new Map();
    this.usageCache = new Map();
  }

  headers(extra = {}) {
    return { ...this.attribution(), ...extra };
  }

  /** Resolve the credential in priority order: stored PAT > env PAT > desktop login. */
  async resolveCredential() {
    let pat = "";
    if (this.credentials && typeof this.credentials.readRecord === "function") {
      try {
        pat = readPatFromRecord(await this.credentials.readRecord(`dsh-qoder-pku/${this.region}-pat`));
      } catch {
        pat = "";
      }
    }
    if (pat) {
      return { kind: credentialKindOf(pat), value: pat, source: "pat", cacheKey: `${this.region}:pat:${pat}` };
    }
    const envPat = (process.env[this.regionInfo.envPat] ?? "").trim();
    if (envPat) {
      return { kind: credentialKindOf(envPat), value: envPat, source: "env", cacheKey: `${this.region}:env:${envPat}` };
    }
    try {
      const { readDesktopAuth } = await import("./desktop-credential.js");
      const auth = await readDesktopAuth(this.region);
      return {
        kind: "desktop", value: auth.accessToken || auth.refreshToken, source: "desktop",
        cacheKey: `${this.region}:desktop:${auth.appDir}:${auth.accessToken}`,
        desktop: auth,
      };
    } catch (error) {
      const err = new QoderError("missing-credential", `没有可用的 Qoder 凭据（${this.regionInfo.label}）。请在设置页填写 PAT，或先登录 Qoder 桌面端。`);
      err.cause = error;
      throw err;
    }
  }

  async ensureHolder(credential, signal) {
    if (credential.kind === "pat") return this.ensurePatHolder(credential, signal);
    return this.ensureDesktopHolder(credential, signal);
  }

  holderValid(holder) {
    return holder && holder.expireAtMs - Date.now() > 300000;
  }

  async ensurePatHolder(credential, signal) {
    const cached = this.holders.get(credential.cacheKey);
    if (this.holderValid(cached)) return cached;
    const pat = credential.value;
    const fingerprint = deriveFingerprint("", pat);
    const outer = {
      payload: JSON.stringify({ personalToken: pat, securityOauthToken: "", refreshToken: "", needRefresh: false, authInfo: {} }),
      encodeVersion: "1",
    };
    const body = cosyEncode(new TextEncoder().encode(JSON.stringify(outer)));
    const date = currentRfc1123Date();
    const url = `${this.regionInfo.gateway}${this.regionInfo.jobTokenPath}`;
    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: this.headers({
          "cosy-machinetoken": fingerprint.machineToken,
          "cosy-machinetype": fingerprint.machineType,
          "login-version": "v2",
          appcode: "cosy",
          accept: "application/json",
          "accept-encoding": "identity",
          "cosy-version": COSY_VERSION_HEADER,
          "cosy-clienttype": COSY_CLIENT_TYPE,
          date,
          signature: signLegacy(date),
          "content-type": "application/json",
          "cosy-machineid": fingerprint.machineId,
        }),
        body,
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new QoderError("transient", `Qoder jobToken request failed: ${truncate(error?.message, 160)}`);
    }
    const text = await response.text();
    if (response.status !== 200) throw failureOf(response.status, text, response.headers);
    const data = parseJson(text);
    if (!data || typeof data !== "object") throw new QoderError("unknown", "Qoder jobToken response was not JSON", response.status);
    const jobToken = {
      id: String(data.id ?? ""),
      name: String(data.name ?? ""),
      expireTime: parseTime(data.expireTime),
      securityOauthToken: String(data.securityOauthToken ?? ""),
      refreshToken: String(data.refreshToken ?? ""),
      userType: String(data.userType ?? "personal_standard"),
    };
    if (!jobToken.id && !jobToken.securityOauthToken) {
      throw new QoderError("auth", "Qoder jobToken response had no identity fields", response.status);
    }
    const session = newCosySession({
      name: jobToken.name, aid: jobToken.id, uid: jobToken.id, yx_uid: "",
      organization_id: "", organization_name: "", user_type: jobToken.userType,
      security_oauth_token: jobToken.securityOauthToken, refresh_token: jobToken.refreshToken,
    }, fingerprint.machineId, fingerprint.machineToken, fingerprint.machineType);
    const holder = {
      kind: "pat", session, fingerprint, jobToken, source: credential.source, cacheKey: credential.cacheKey,
      expireAtMs: jobToken.expireTime ?? Date.now() + 30 * 60 * 1000,
    };
    await this.refreshSashToken(pat, holder, signal);
    this.holders.set(credential.cacheKey, holder);
    return holder;
  }

  /** Non-fatal sash token exchange; usage falls back to the job token when it fails. */
  async refreshSashToken(pat, holder, signal) {
    try {
      const response = await fetch(`${this.regionInfo.openapi}/api/v1/jobToken/exchange`, {
        method: "POST",
        headers: this.headers({ "content-type": "application/json", accept: "application/json" }),
        body: JSON.stringify({ personal_token: pat }),
        ...(signal ? { signal } : {}),
      });
      const text = await response.text();
      if (response.status !== 200) return;
      const data = parseJson(text) ?? {};
      const token = typeof data.token === "string" ? data.token : typeof data.job_token === "string" ? data.job_token : "";
      if (!token) return;
      holder.sashToken = token;
      holder.sashExpireAtMs = parseTime(data.expires_at);
    } catch {
      // usage falls back to holder.jobToken.securityOauthToken
    }
  }

  async fetchUserInfo(accessToken, signal) {
    try {
      const response = await fetch(`${this.regionInfo.openapi}/api/v1/userinfo`, {
        headers: this.headers({ authorization: `Bearer ${accessToken}`, accept: "application/json" }),
        ...(signal ? { signal } : {}),
      });
      if (response.status !== 200) return undefined;
      const data = await response.json();
      if (!data || typeof data !== "object") return undefined;
      return {
        id: String(data.id ?? ""),
        name: String(data.name ?? data.username ?? ""),
        email: typeof data.email === "string" ? data.email : undefined,
      };
    } catch {
      return undefined;
    }
  }

  async ensureDesktopHolder(credential, signal) {
    const cached = this.holders.get(credential.cacheKey);
    if (this.holderValid(cached)) return cached;
    const { refreshDesktopToken } = await import("./desktop-credential.js");
    let auth = credential.desktop;
    if (!auth) {
      auth = {
        source: "desktop", appDir: "", accessToken: credential.value.startsWith("dt-") ? credential.value : "",
        refreshToken: credential.value.startsWith("drt-") ? credential.value : "",
        machineId: "", user: undefined,
      };
      if (!auth.machineId) {
        try {
          const { readDesktopMachineId } = await import("./desktop-credential.js");
          auth.machineId = await readDesktopMachineId(this.region);
        } catch { /* best effort */ }
      }
    }
    const now = Date.now();
    const needsRefresh = !auth.accessToken || (auth.expiresAtMs !== undefined && auth.expiresAtMs <= now + 300000);
    let accessToken = auth.accessToken;
    let refreshToken = auth.refreshToken;
    let expiresAtMs = auth.expiresAtMs;
    if ((needsRefresh || !accessToken) && refreshToken) {
      const refreshed = await refreshDesktopToken(this.regionInfo.openapi, refreshToken, auth.machineId ?? "", this.attribution(), signal);
      accessToken = refreshed.accessToken;
      refreshToken = refreshed.refreshToken;
      expiresAtMs = refreshed.expiresAtMs;
    }
    if (!accessToken) throw new QoderError("auth", "Qoder desktop login has no usable access token");
    let user = auth.user;
    if (!user || !user.id) user = await this.fetchUserInfo(accessToken, signal) ?? user;
    const uid = user?.id ?? "";
    const displayName = user?.name ?? "qoder-desktop";
    const fingerprint = deriveFingerprint(uid, accessToken);
    const session = newCosySession({
      name: displayName, aid: uid, uid, yx_uid: "", organization_id: "", organization_name: "",
      user_type: "teams", security_oauth_token: accessToken, refresh_token: refreshToken ?? "",
    }, fingerprint.machineId, fingerprint.machineToken, fingerprint.machineType);
    const holder = {
      kind: "desktop", session, fingerprint, accessToken, refreshToken, uid, displayName, cacheKey: credential.cacheKey,
      source: credential.source,
      jobToken: { id: uid, name: displayName, securityOauthToken: accessToken, refreshToken, userType: "teams", expireTime: expiresAtMs },
      expireAtMs: Math.min(expiresAtMs ?? Date.now() + 30 * 60 * 1000, Date.now() + 30 * 60 * 1000),
    };
    this.holders.set(credential.cacheKey, holder);
    return holder;
  }

  async bearerGet(holder, url, signal, accept = "application/json") {
    const pathSig = pathSigFrom(url);
    const payloadB64 = buildPayloadB64(holder.session.info);
    const date = String(Math.floor(Date.now() / 1000));
    const bearer = composeBearer(payloadB64, signRequest(payloadB64, holder.session.cosyKey, date, "", pathSig));
    const response = await fetch(url, {
      headers: this.headers({
        "cosy-data-policy": "agree",
        "cosy-clienttype": COSY_CLIENT_TYPE,
        "login-version": "v2",
        "cosy-scene": "assistant",
        "cosy-business-product": "ide",
        "cosy-business-type": "agent",
        "cosy-machinetype": holder.session.machineType,
        "cosy-date": date,
        "cosy-user": holder.session.identity.uid,
        "cosy-key": holder.session.cosyKey,
        accept,
        authorization: bearer,
        "cosy-version": COSY_VERSION_HEADER,
        "cosy-machineid": holder.session.machineId,
        "cosy-machinetoken": holder.session.machineToken,
      }),
      ...(signal ? { signal } : {}),
    });
    const text = await response.text();
    if (response.status !== 200) throw failureOf(response.status, text, response.headers);
    const data = parseJson(text);
    if (data === undefined) throw new QoderError("unknown", "Qoder response was not JSON", response.status);
    return data;
  }

  /** Fetch the live model catalogue. */
  async fetchModels(credential, signal) {
    const holder = await this.ensureHolder(credential, signal);
    const data = await this.bearerGet(holder, `${this.regionInfo.gateway}${this.regionInfo.modelsPath}`, signal);
    return Array.isArray(data.chat) ? data.chat : [];
  }

  /** Validate a PAT by exchanging it for a jobToken. */
  async validatePat(pat, signal) {
    const fake = { kind: "pat", value: pat, source: "pat", cacheKey: `${this.region}:validate:${pat}:${Date.now()}` };
    await this.ensurePatHolder(fake, signal);
    return true;
  }

  async usageRequest(holder, token, signal) {
    const response = await fetch(`${this.regionInfo.openapi}/sash/api/v2/me/usage`, {
      headers: this.headers({
        authorization: `Bearer ${token}`,
        accept: "application/json",
        "cosy-clienttype": COSY_CLIENT_TYPE,
        "accept-language": "zh-CN",
      }),
      ...(signal ? { signal } : {}),
    });
    const text = await response.text();
    if (response.status !== 200) throw failureOf(response.status, text, response.headers);
    const data = parseJson(text);
    if (data === undefined) throw new QoderError("unknown", "Qoder usage response was not JSON", response.status);
    return parseUsage(data);
  }

  /** Read usage for the active credential. */
  async fetchUsage(signal) {
    const credential = await this.resolveCredential();
    if (credential.source === "desktop") {
      const holder = await this.ensureDesktopHolder(credential, signal);
      return { usage: await this.usageRequest(holder, holder.accessToken, signal), source: "desktop" };
    }
    const holder = await this.ensureHolder(credential, signal);
    const token = holder.sashToken || holder.jobToken.securityOauthToken;
    if (!token) throw new QoderError("auth", "Qoder returned no token usable for usage requests");
    try {
      return { usage: await this.usageRequest(holder, token, signal), source: credential.source };
    } catch (error) {
      if (error instanceof QoderError && (error.status === 401 || error.status === 403) && credential.kind === "pat") {
        try {
          return { usage: await this.usageRequest(holder, credential.value, signal), source: credential.source };
        } catch { /* surface the original error */ }
      }
      throw error;
    }
  }

  /**
   * Stream a chat completion. Yields normalized events:
   * `{content, reasoningContent, toolCalls?, finishReason?, usage?}`.
   */
  async *streamChat(credential, options) {
    const holder = await this.ensureHolder(credential, options.signal);
    const { createChatBodyTemplate, applyModelConfig } = await import("./messages.js");
    const bodyObject = createChatBodyTemplate();
    applyModelConfig(bodyObject, {
      modelKey: options.modelKey,
      isVl: options.isVl,
      isReasoning: options.isReasoning,
      userType: options.userType ?? holder.jobToken.userType,
    });
    if (options.reasoningEffort) {
      bodyObject.reasoningEffort = options.reasoningEffort;
      bodyObject.parameters = { ...(bodyObject.parameters ?? {}), reasoning_effort: options.reasoningEffort };
    }
    const prompt = options.prompt ?? "";
    bodyObject.messages = options.messages;
    if (Array.isArray(options.tools) && options.tools.length > 0) bodyObject.tools = options.tools;
    bodyObject.request_id = crypto.randomUUID();
    bodyObject.chat_record_id = bodyObject.request_id;
    bodyObject.request_set_id = crypto.randomUUID();
    bodyObject.session_id = options.sessionId || crypto.randomUUID();
    bodyObject.business.id = crypto.randomUUID();
    bodyObject.business.name = prompt.slice(0, 30) || "hi";
    bodyObject.business.begin_at = Date.now();
    const encodedBody = cosyEncode(new TextEncoder().encode(JSON.stringify(bodyObject)));
    const url = `${this.regionInfo.gateway}${this.regionInfo.chatPath}`;
    const date = String(Math.floor(Date.now() / 1000));
    const payloadB64 = buildPayloadB64(holder.session.info);
    const bearer = composeBearer(payloadB64, signRequest(payloadB64, holder.session.cosyKey, date, encodedBody, pathSigFrom(url)));
    const response = await fetch(url, {
      method: "POST",
      headers: this.headers({
        "cosy-data-policy": "agree",
        "content-type": "application/json",
        "cosy-clienttype": COSY_CLIENT_TYPE,
        "login-version": "v2",
        "cosy-scene": "assistant",
        "cosy-business-product": "ide",
        "cosy-business-type": "agent",
        "cosy-machinetype": holder.session.machineType,
        "cosy-date": date,
        "cosy-user": holder.session.identity.uid,
        "cosy-key": holder.session.cosyKey,
        "cache-control": "no-cache",
        accept: "text/event-stream",
        authorization: bearer,
        "cosy-version": COSY_VERSION_HEADER,
        "cosy-machineid": holder.session.machineId,
        "cosy-machinetoken": holder.session.machineToken,
        "x-model-key": options.modelKey,
        "x-model-source": "system",
      }),
      body: encodedBody,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (response.status !== 200) {
      const text = await response.text();
      throw failureOf(response.status, text, response.headers);
    }
    if (!response.body) throw new QoderError("transient", "Qoder chat response had no body");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload) continue;
          if (payload === "[DONE]") {
            yield { done: true };
            continue;
          }
          const wrapper = parseJson(payload);
          if (!wrapper || typeof wrapper !== "object") continue;
          const scv = wrapper.statusCodeValue;
          if (scv !== undefined && scv !== null && Number(scv) !== 200) {
            const detail = typeof wrapper.body === "string" ? wrapper.body : payload;
            throw failureOf(Number(scv), detail);
          }
          let inner;
          if (typeof wrapper.body === "string" && wrapper.body !== "") inner = parseJson(wrapper.body);
          else if (wrapper.choices || wrapper.usage) inner = wrapper;
          if (!inner || typeof inner !== "object") continue;
          if (typeof inner.code === "string" && inner.code !== "" && inner.code !== "0") {
            const message = typeof inner.message === "string" ? inner.message : JSON.stringify(inner.message ?? "");
            throw new QoderError(classifyBusinessCode(inner.code), `Qoder business error code=${inner.code}: ${truncate(message, 300)}`, 0, inner.code, retryAfterMsOf(message));
          }
          let event;
          for (const choice of Array.isArray(inner.choices) ? inner.choices : []) {
            const delta = choice?.delta;
            if (delta && typeof delta === "object") {
              const content = typeof delta.content === "string" ? delta.content : "";
              const reasoningContent = typeof delta.reasoning_content === "string" ? delta.reasoning_content : "";
              const toolCalls = Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0 ? delta.tool_calls : undefined;
              if (content || reasoningContent || toolCalls) {
                event ??= {};
                event.content = (event.content ?? "") + content;
                event.reasoningContent = (event.reasoningContent ?? "") + reasoningContent;
                if (toolCalls) event.toolCalls = toolCalls;
              }
            }
            if (typeof choice?.finish_reason === "string" && choice.finish_reason !== "") {
              event ??= {};
              event.finishReason = choice.finish_reason;
            }
          }
          if (inner.usage && typeof inner.usage === "object") {
            event ??= {};
            event.usage = inner.usage;
          }
          if (event) yield event;
        }
      }
    } finally {
      try { reader.releaseLock(); } catch { /* ignore */ }
    }
  }
}
