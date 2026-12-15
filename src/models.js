/**
 * Qoder model catalogue parsing and preference projection.
 *
 * The catalogue comes from `/algo/api/v2/model/list`; the built-in fallback is a
 * snapshot of that endpoint so the provider is usable before the first refresh.
 */
import { FALLBACK_RAW_MODELS } from "./fallback-models.js";

export const EFFORT_ORDER = ["minimal", "low", "medium", "high", "xhigh", "max"];
export const ROUTER_MODEL_IDS = new Set(["auto"]);
export const ABSTRACT_MODEL_IDS = new Set(["fast", "ultimate", "efficient"]);
export const GLOBAL_ONLY_MODEL_IDS = new Set(["smodel", "cmodel"]);
export const CONTEXT_DEFAULT = 200000;

function normalizeKey(value) {
  return String(value ?? "").trim().toLowerCase();
}

function supportsThinkingOf(raw) {
  const efforts = thinkingEffortsOf(raw.thinking_config);
  return raw.is_reasoning === true || efforts.length > 0;
}

function thinkingEffortsOf(config) {
  const efforts = config?.enabled?.efforts;
  if (!efforts || typeof efforts !== "object" || Array.isArray(efforts)) return [];
  return Object.keys(efforts).filter((name) => typeof name === "string" && name !== "").sort((a, b) => {
    const ia = EFFORT_ORDER.indexOf(a);
    const ib = EFFORT_ORDER.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}

function declaredDefaultEffort(raw, efforts) {
  const config = raw.thinking_config?.enabled?.efforts;
  if (!config || typeof config !== "object") return undefined;
  const declared = efforts.find((name) => config[name]?.is_default === true);
  if (declared) return declared;
  if (efforts.includes("medium")) return "medium";
  if (efforts.length === 0) return undefined;
  return efforts[Math.floor((efforts.length - 1) / 2)];
}

function contextTiersOf(raw) {
  const config = raw.context_config;
  if (!config || typeof config !== "object") return [];
  return [...new Set(Object.values(config)
    .map((entry) => (entry && typeof entry === "object" ? entry.token_count : undefined))
    .filter((value) => typeof value === "number" && Number.isFinite(value) && value > 0))]
    .sort((a, b) => a - b);
}

function defaultContextOf(raw, tiers) {
  const config = raw.context_config;
  if (config && typeof config === "object") {
    const entries = Object.values(config).filter((entry) => entry && typeof entry === "object");
    const declared = entries.find((entry) => entry.is_default === true);
    if (declared && typeof declared.token_count === "number" && declared.token_count > 0) return declared.token_count;
    if (tiers.length > 0) return tiers[0];
  }
  if (typeof raw.max_input_tokens === "number" && raw.max_input_tokens > 0) return raw.max_input_tokens;
  return CONTEXT_DEFAULT;
}

/** Parse one upstream `model/list` entry. */
export function parseModel(raw) {
  if (!raw || typeof raw !== "object") return undefined;
  const key = typeof raw.key === "string" ? raw.key : "";
  if (!key) return undefined;
  const displayName = typeof raw.display_name === "string" && raw.display_name ? raw.display_name : key;
  const efforts = thinkingEffortsOf(raw.thinking_config);
  const supportsThinking = supportsThinkingOf(raw);
  const hasDisabled = Boolean(raw.thinking_config && Object.prototype.hasOwnProperty.call(raw.thinking_config, "disabled"));
  const tiers = contextTiersOf(raw);
  const contextWindow = defaultContextOf(raw, tiers);
  const defaultEffort = declaredDefaultEffort(raw, efforts);
  return {
    key,
    displayName,
    priceFactor: typeof raw.price_factor === "number" ? raw.price_factor : 1,
    contextWindow,
    contextTiers: tiers.length > 1 ? tiers : undefined,
    supportsImages: raw.is_vl === true,
    supportsThinking,
    canDisableThinking: hasDisabled || supportsThinking,
    thinkingEfforts: efforts,
    ...(defaultEffort === undefined ? {} : { defaultThinkingEffort: defaultEffort }),
    isDefault: raw.is_default === true,
    isFree: raw.is_free === true,
  };
}

/** Remove routers, abstract routes, and (for CN) globally-only ids. */
export function visibleModels(models, region) {
  return models.filter((model) => {
    const key = normalizeKey(model.key);
    if (ROUTER_MODEL_IDS.has(key) || ABSTRACT_MODEL_IDS.has(key)) return false;
    if (region === "cn" && GLOBAL_ONLY_MODEL_IDS.has(key)) return false;
    return true;
  });
}

/** Models from the built-in snapshot, filtered for the region. */
export function fallbackModels(region) {
  const parsed = FALLBACK_RAW_MODELS.map(parseModel).filter(Boolean);
  return visibleModels(parsed, region);
}

export function parseLiveModels(rawList, region) {
  const parsed = (Array.isArray(rawList) ? rawList : []).map(parseModel).filter(Boolean);
  return visibleModels(parsed, region);
}

/**
 * Project stored user preferences onto a model.
 * @param {object} model parsed model.
 * @param {{contextBudgets?:Record<string,unknown>, thinkingEfforts?:Record<string,unknown>}} prefs
 */
export function withPreferences(model, prefs = {}) {
  const budgets = prefs.contextBudgets && typeof prefs.contextBudgets === "object" ? prefs.contextBudgets : {};
  const efforts = prefs.thinkingEfforts && typeof prefs.thinkingEfforts === "object" ? prefs.thinkingEfforts : {};
  const configuredBudget = budgets[model.key];
  const contextWindow = typeof configuredBudget === "number" && Number.isFinite(configuredBudget) && configuredBudget > 0
    ? configuredBudget
    : model.contextWindow;
  const configuredEffort = typeof efforts[model.key] === "string" ? efforts[model.key] : undefined;
  let defaultThinkingEffort = model.defaultThinkingEffort;
  if (configuredEffort !== undefined) {
    if (configuredEffort === "off" && model.supportsThinking && model.canDisableThinking) defaultThinkingEffort = "off";
    else if (model.thinkingEfforts.includes(configuredEffort)) defaultThinkingEffort = configuredEffort;
  }
  return { ...model, contextWindow, defaultThinkingEffort };
}

/** Modalities advertised to DSH. Text-only models let DSH project images to text. */
export function inputModalitiesOf(model) {
  return model.supportsImages ? ["text", "image"] : ["text"];
}

/** Map to DSH's `LlmModelInfo` shape (provider added by the adapter). */
export function toModelInfo(model) {
  return {
    id: model.key,
    name: model.displayName,
    inputModalities: inputModalitiesOf(model),
  };
}

/**
 * Map to DSH's `LlmResolvedModelInfo` shape (provider added by the adapter).
 * Reasoning metadata exposes every upstream effort plus an `off` option when
 * the model can disable thinking.
 */
export function toResolvedModelInfo(model) {
  const efforts = [];
  if (model.supportsThinking && model.thinkingEfforts.length > 0) {
    if (model.canDisableThinking) efforts.push({ id: "off", name: "Off" });
    for (const effort of model.thinkingEfforts) efforts.push({ id: effort, name: effort });
  }
  const defaultEffort = model.defaultThinkingEffort && (efforts.some((entry) => entry.id === model.defaultThinkingEffort))
    ? model.defaultThinkingEffort
    : undefined;
  return {
    id: model.key,
    name: model.displayName,
    inputModalities: inputModalitiesOf(model),
    context: { contextWindow: model.contextWindow },
    ...(efforts.length > 0 ? {
      reasoning: {
        efforts,
        ...(defaultEffort === undefined ? {} : { defaultEffort }),
      },
    } : {}),
  };
}
