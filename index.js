/**
 * dsh-qoder-pku — Host entry.
 *
 * Registers the `qoder` (CN) and `qoder-global` providers, the plugin's HTTP
 * routes, and the settings schema. Credentials come from (in order) a stored
 * PAT, an environment PAT, or the Qoder desktop login state.
 */
import z from "@deepseek-ai/schemastery";
import { attributionHeaders } from "@deepseek-ai/dsh-llm";
import { QoderAdapter } from "./src/adapter.js";
import { QoderUpstream } from "./src/upstream.js";
import { createUsageReader, registerRoutes } from "./src/routes.js";

export const name = "dsh-qoder-pku";
export const inject = ["llm"];

const regionConfig = z.object({
  enabled: z.boolean().default(true).description("Offer this region's models in the DSH model picker."),
  showCredits: z.boolean().default(true).description("Show the credit readout in the composer."),
  contextBudgets: z.dict(z.number()).default({}).description("Per-model context budget overrides, keyed by model id."),
  thinkingEfforts: z.dict(z.string()).default({}).description("Per-model default thinking effort overrides, keyed by model id."),
});

export const Config = z.object({
  regions: z.dict(regionConfig).default({}),
  pollMinutes: z.number().min(1).default(5).description("How often the usage readouts refresh, in minutes."),
});

function regionConfigOf(config, region) {
  const regions = config?.regions;
  const slot = regions && typeof regions === "object" ? regions[region] : undefined;
  return slot && typeof slot === "object" ? slot : {};
}

export function apply(ctx, config) {
  const namespace = "dsh-qoder-pku";
  const effective = config && typeof config === "object" ? config : {};
  const credentials = ctx.get("credentials");
  const upstreams = {};
  const adapters = {};
  const releases = [];

  for (const region of ["cn", "global"]) {
    upstreams[region] = new QoderUpstream(region, {
      attribution: attributionHeaders,
      logger: ctx.logger,
      credentials,
    });
  }
  const getUsage = createUsageReader((region) => upstreams[region]);

  const deps = {
    namespace,
    credentialsOf: () => ctx.get("credentials"),
    upstreamOf: (region) => {
      if (!upstreams[region]) upstreams[region] = new QoderUpstream(region, { attribution: attributionHeaders, logger: ctx.logger, credentials: ctx.get("credentials") });
      return upstreams[region];
    },
    getModels: async (region, options = {}) => {
      const adapter = adapters[region];
      if (!adapter) return [];
      const models = await adapter.modelsWithPrefs(undefined, options.force === true);
      return models.map((model) => ({
        key: model.key,
        displayName: model.displayName,
        priceFactor: model.priceFactor,
        contextWindow: model.contextWindow,
        contextTiers: model.contextTiers ?? [],
        supportsImages: model.supportsImages,
        supportsThinking: model.supportsThinking,
        canDisableThinking: model.canDisableThinking,
        thinkingEfforts: model.thinkingEfforts,
        defaultThinkingEffort: model.defaultThinkingEffort ?? undefined,
        isDefault: model.isDefault,
        isFree: model.isFree,
      }));
    },
    getUsage,
  };

  try {
    for (const region of ["cn", "global"]) {
      if (regionConfigOf(effective, region).enabled === false) continue;
      const adapter = new QoderAdapter({
        ctx,
        region,
        upstream: upstreams[region],
        getRegionConfig: () => {
          return regionConfigOf(effective, region);
        },
      });
      adapters[region] = adapter;
      releases.push(ctx.llm.registerAdapter([adapter.provider], adapter));
    }
  } catch (error) {
    // A partial registration must not leave the first provider mounted.
    for (const release of releases) {
      try { if (typeof release === "function") release(); } catch { /* ignore */ }
    }
    throw error;
  }
  // Optional web server: routes are mounted when the profile provides one.
  ctx.inject(["webServer"], (ctxWithWeb) => {
    const disposers = registerRoutes(ctxWithWeb, deps);
    ctxWithWeb.effect(() => () => {
      for (const dispose of disposers) {
        try { dispose(); } catch { /* ignore */ }
      }
    }, "dsh-qoder-pku: web routes");
  });

  ctx.effect(() => () => {
    for (const release of releases) {
      try { if (typeof release === "function") release(); } catch { /* ignore */ }
    }
  }, "dsh-qoder-pku: provider registration");
}
