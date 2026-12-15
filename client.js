window.__ModuleLoader__.load({
	id: "@local/dsh-connect-qoder-local",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		const react = require("react");
		const h = react.createElement;
		const NS = "qoder-local";
		const ROUTE = "/plugins/qoder-local";
		const name = "qoder-local-client";
		const inject = ["slots", "locale"];
		const REGIONS = [
			{ key: "cn", provider: "qoder", labelKey: "region.cn" },
			{ key: "global", provider: "qoder-global", labelKey: "region.global" },
		];
		const LOCALES = {
			zh: {
				"section.label": "Qoder",
				"section.title": "Qoder 连接",
				"region.cn": "国内版（CN）",
				"region.global": "国际版（Global）",
				"usage.title": "用量",
				"usage.loading": "正在读取…",
				"usage.remaining": "剩余",
				"usage.remainingCredits": "剩余 {remaining} 积分",
				"usage.total": "总上限 {total}",
				"usage.org": "组织资源包：剩余 {remaining} / 上限 {cap}",
				"usage.planExpiresAt": "套餐到期：{when}",
				"usage.exceeded": "额度已用完",
				"usage.dedicated": "{name}：剩余 {remaining}",
				"usage.dedicatedFallback": "专属积分包",
				"usage.noCredential": "未配置凭据。填写 PAT，或先登录 Qoder 桌面端。",
				"usage.error": "用量读取失败：{message}",
				"credentials.title": "凭据",
				"credentials.source": "当前来源：{source}",
				"credentials.source.desktop": "Qoder 桌面登录",
				"credentials.source.pat": "手动 PAT",
				"credentials.source.env": "环境变量 PAT",
				"credentials.source.none": "无",
				"credentials.patLabel": "个人访问令牌（PAT）",
				"credentials.placeholder": "pt-...",
				"credentials.save": "保存 PAT",
				"credentials.clear": "清除 PAT",
				"credentials.saved": "已保存。手动 PAT 优先于桌面登录。",
				"credentials.cleared": "已清除。将回退到环境变量或桌面登录。",
				"credentials.hint": "保存后会覆盖桌面登录态。清除后回退到环境变量或桌面登录。",
				"credentials.envHint": "检测到环境变量 {name}，未保存手动 PAT 时使用它。",
				"models.title": "模型配置",
				"models.loading": "正在读取模型目录…",
				"models.error": "模型目录读取失败：{message}",
				"models.empty": "没有可用模型。",
				"models.context": "上下文预算",
				"models.effort": "默认思考强度",
				"models.off": "关闭思考",
				"models.default": "默认",
				"models.refresh": "刷新目录",
				"settings.title": "连接设置",
				"settings.enabled": "向 DSH 提供此供应商",
				"settings.showCredits": "在输入框显示积分",
				"settings.hint": "修改后插件会自动重载。模型选择器与思考强度由 DSH 提供。",
				"settings.saveFailed": "保存失败。",
				"settings.saving": "正在保存…",
				"composer.credits": "积分",
				"composer.loading": "积分读取中",
				"composer.error": "积分读取失败",
				"error.network": "网络请求失败",
			},
			en: {
				"section.label": "Qoder",
				"section.title": "Qoder connection",
				"region.cn": "China (CN)",
				"region.global": "Global",
				"usage.title": "Usage",
				"usage.loading": "Loading…",
				"usage.remaining": "Remaining",
				"usage.remainingCredits": "{remaining} credits remaining",
				"usage.total": "Cap {total}",
				"usage.org": "Organization package: {remaining} remaining / cap {cap}",
				"usage.planExpiresAt": "Plan expires: {when}",
				"usage.exceeded": "Quota exhausted",
				"usage.dedicated": "{name}: {remaining} remaining",
				"usage.dedicatedFallback": "Dedicated credit package",
				"usage.noCredential": "No credential. Enter a PAT, or sign in to the Qoder desktop app first.",
				"usage.error": "Failed to read usage: {message}",
				"credentials.title": "Credential",
				"credentials.source": "Current source: {source}",
				"credentials.source.desktop": "Qoder desktop login",
				"credentials.source.pat": "Manual PAT",
				"credentials.source.env": "Environment PAT",
				"credentials.source.none": "None",
				"credentials.patLabel": "Personal access token (PAT)",
				"credentials.placeholder": "pt-...",
				"credentials.save": "Save PAT",
				"credentials.clear": "Clear PAT",
				"credentials.saved": "Saved. A manual PAT takes priority over the desktop login.",
				"credentials.cleared": "Cleared. Falling back to the environment variable or desktop login.",
				"credentials.hint": "Saving overrides the desktop login. Clearing falls back to the environment variable or desktop login.",
				"credentials.envHint": "Environment variable {name} is set; it is used when no manual PAT is saved.",
				"models.title": "Model settings",
				"models.loading": "Loading model catalogue…",
				"models.error": "Failed to load model catalogue: {message}",
				"models.empty": "No models available.",
				"models.context": "Context budget",
				"models.effort": "Default thinking effort",
				"models.off": "Off",
				"models.default": "Default",
				"models.refresh": "Refresh catalogue",
				"settings.title": "Connection",
				"settings.enabled": "Offer this provider to DSH",
				"settings.showCredits": "Show credits in the composer",
				"settings.hint": "Changes reload the plugin automatically. Model choice and thinking effort are provided by DSH.",
				"settings.saveFailed": "Save failed.",
				"settings.saving": "Saving…",
				"composer.credits": "credits",
				"composer.loading": "Loading credits",
				"composer.error": "Credits unavailable",
				"error.network": "Network request failed",
			},
		};

		function unwrapVolatile(value) {
			if (value === null || typeof value !== "object") return value;
			if (typeof value.get === "function") return unwrapVolatile(value.get());
			if (Array.isArray(value)) return value.map(unwrapVolatile);
			const out = {};
			for (const key of Object.keys(value)) out[key] = unwrapVolatile(value[key]);
			return out;
		}

		function regionsOf(value) {
			const unwrapped = unwrapVolatile(value);
			if (!unwrapped || typeof unwrapped !== "object") return {};
			const rooms = unwrapped.regions;
			if (rooms && typeof rooms === "object") return rooms;
			return unwrapped;
		}

		function slotOf(value, region) {
			const slot = regionsOf(value)[region];
			return slot && typeof slot === "object" ? slot : {};
		}

		function formatNumber(value) {
			return typeof value === "number" && Number.isFinite(value)
				? value.toLocaleString(undefined, { maximumFractionDigits: 0 })
				: "—";
		}

		function formatTime(value) {
			if (typeof value !== "number" || !Number.isFinite(value)) return "—";
			const ms = value < 1e12 ? value * 1000 : value;
			try { return new Date(ms).toLocaleString(); } catch { return "—"; }
		}

		async function getJson(url, signal) {
			let response;
			try {
				response = await fetch(url, { headers: { accept: "application/json" }, ...(signal ? { signal } : {}) });
			} catch (error) {
				if (signal?.aborted) throw error;
				throw new Error("network");
			}
			let body;
			try { body = await response.json(); } catch { body = {}; }
			if (!response.ok && !body.error) throw new Error(body.error ?? "request failed");
			return body;
		}

		function useJson(path, intervalMs) {
			const [state, setState] = react.useState({ data: undefined, error: undefined, loading: true });
			const [tick, setTick] = react.useState(0);
			react.useEffect(() => {
				let cancelled = false;
				let timer;
				const controller = new AbortController();
				const load = async () => {
					try {
						const data = await getJson(path, controller.signal);
						if (cancelled) return;
						if (data && data.ok === false && data.reason !== "no-credential") {
							setState({ data, error: data.error ?? "request failed", loading: false });
						} else {
							setState({ data, error: undefined, loading: false });
						}
					} catch (error) {
						if (cancelled || controller.signal.aborted) return;
						setState((prev) => ({ ...prev, loading: false, error: String(error?.message ?? error) }));
					}
				};
				void load();
				if (intervalMs > 0) timer = setInterval(load, intervalMs);
				return () => {
					cancelled = true;
					controller.abort();
					if (timer) clearInterval(timer);
				};
			}, [path, intervalMs, tick]);
			return { ...state, reload: () => setTick((n) => n + 1) };
		}

		function useScope(scope) {
			const [, setRevision] = react.useState(0);
			react.useEffect(() => {
				if (!scope || typeof scope.subscribe !== "function") return undefined;
				return scope.subscribe(() => setRevision((n) => n + 1));
			}, [scope]);
		}

		function styles() {
			return {
				page: { display: "flex", flexDirection: "column", gap: "16px", padding: "4px 0 24px", color: "var(--dsw-alias-label-primary)", fontSize: "13px" },
				region: { display: "flex", flexDirection: "column", gap: "12px", padding: "14px", border: "0.5px solid var(--dsw-alias-border-l3)", borderRadius: "10px", background: "var(--dsw-alias-bg-module-platform)" },
				head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" },
				title: { fontSize: "14px", fontWeight: 600, margin: 0 },
				sub: { fontSize: "12px", color: "var(--dsw-alias-label-secondary)", margin: 0 },
				row: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" },
				field: { display: "flex", flexDirection: "column", gap: "4px", minWidth: "180px", flex: "1 1 180px" },
				label: { fontSize: "12px", color: "var(--dsw-alias-label-secondary)" },
				input: { height: "28px", padding: "0 8px", borderRadius: "6px", border: "0.5px solid var(--dsw-alias-border-l3)", background: "var(--dsw-alias-bg-module-base)", color: "var(--dsw-alias-label-primary)", fontSize: "12px" },
				button: { height: "28px", padding: "0 10px", borderRadius: "6px", border: "0.5px solid var(--dsw-alias-border-l3)", background: "var(--dsw-alias-bg-module-base)", color: "var(--dsw-alias-label-primary)", fontSize: "12px", cursor: "pointer" },
				buttonPrimary: { height: "28px", padding: "0 10px", borderRadius: "6px", border: "none", background: "var(--dsw-alias-state-business-primary)", color: "var(--dsw-alias-label-on-business-primary, #fff)", fontSize: "12px", cursor: "pointer" },
				error: { color: "var(--dsw-alias-state-danger-primary, #b42318)", fontSize: "12px", margin: 0 },
				ok: { color: "var(--dsw-alias-label-secondary)", fontSize: "12px", margin: 0 },
				models: { display: "flex", flexDirection: "column", gap: "8px" },
				model: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", paddingTop: "8px", borderTop: "0.5px solid var(--dsw-alias-border-l3)" },
				modelName: { minWidth: "160px", fontSize: "12px", fontWeight: 500 },
				select: { height: "26px", borderRadius: "6px", border: "0.5px solid var(--dsw-alias-border-l3)", background: "var(--dsw-alias-bg-module-base)", color: "var(--dsw-alias-label-primary)", fontSize: "12px" },
				checkbox: { display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", cursor: "pointer" },
			};
		}

		function RegionPanel(props) {
			const { region, t, scope, style } = props;
			const [pat, setPat] = react.useState("");
			const [notice, setNotice] = react.useState(undefined);
			const [saving, setSaving] = react.useState(false);
			const [tick, setTick] = react.useState(0);
			const usage = useJson(`${ROUTE}/usage?region=${region.key}`, 60000);
			const models = useJson(`${ROUTE}/models?region=${region.key}`, 300000);
			const status = useJson(`${ROUTE}/status?region=${region.key}`, 0);
			useScope(scope);
			const snapshot = scope?.getSnapshot?.();
			const value = unwrapVolatile(snapshot?.value) ?? {};
			const slot = slotOf(value, region.key);
			const ready = snapshot?.status === "ready";
			const disabled = !ready || !snapshot?.writable || saving;

			const saveRegion = async (patch) => {
				if (!scope) return false;
				const current = unwrapVolatile(scope.getSnapshot()?.value) ?? {};
				const regions = { ...regionsOf(current) };
				regions[region.key] = { ...slotOf(current, region.key), ...patch };
				setSaving(true);
				setNotice(undefined);
				try {
					const ok = await scope.set("regions", regions);
					setNotice(ok ? undefined : t("settings.saveFailed"));
					return ok;
				} catch (error) {
					setNotice(`${t("settings.saveFailed")} ${String(error?.message ?? "")}`);
					return false;
				} finally {
					setSaving(false);
				}
			};

			const savePat = async (action) => {
				setSaving(true);
				setNotice(undefined);
				try {
					const response = await fetch(`${ROUTE}/pat`, {
						method: "POST",
						headers: { "content-type": "application/json", accept: "application/json" },
						body: JSON.stringify(action === "clear" ? { region: region.key, action: "clear" } : { region: region.key, pat: pat.trim() }),
					});
					const body = await response.json().catch(() => ({}));
					if (!response.ok || !body.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
					setPat("");
					setNotice(t(action === "clear" ? "credentials.cleared" : "credentials.saved"));
					status.reload();
					usage.reload();
				} catch (error) {
					setNotice(t("usage.error", { message: String(error?.message ?? error) }));
				} finally {
					setSaving(false);
				}
			};

			const usageData = usage.data;
			const usageDoc = usageData?.usage;
			const credits = usageDoc?.credits;
			const org = usageDoc?.orgResourcePackage;
			const dedicated = Array.isArray(usageDoc?.dedicatedResourcePackages) ? usageDoc.dedicatedResourcePackages : [];
			const sourceKey = status.data?.source ?? "none";
			const sourceLabel = t(`credentials.source.${sourceKey}`);
			const currentContext = (model) => {
				const budgets = slot.contextBudgets && typeof slot.contextBudgets === "object" ? slot.contextBudgets : {};
				return typeof budgets[model.key] === "number" ? budgets[model.key] : model.contextWindow;
			};
			const currentEffort = (model) => {
				const efforts = slot.thinkingEfforts && typeof slot.thinkingEfforts === "object" ? slot.thinkingEfforts : {};
				const configured = efforts[model.key];
				if (typeof configured === "string") return configured;
				return model.defaultThinkingEffort ?? "";
			};
			const setBudget = (model, value) => {
				const next = { ...(slot.contextBudgets && typeof slot.contextBudgets === "object" ? slot.contextBudgets : {}) };
				next[model.key] = Number(value);
				void saveRegion({ contextBudgets: next });
			};
			const setEffort = (model, value) => {
				const next = { ...(slot.thinkingEfforts && typeof slot.thinkingEfforts === "object" ? slot.thinkingEfforts : {}) };
				if (value === "") delete next[model.key];
				else next[model.key] = value;
				void saveRegion({ thinkingEfforts: next });
			};

			return h("section", { style: style.region },
				h("div", { style: style.head },
					h("h3", { style: style.title }, t(region.labelKey)),
					h("label", { style: style.checkbox },
						h("input", { type: "checkbox", checked: slot.enabled !== false, disabled, onChange: (event) => void saveRegion({ enabled: event.target.checked }) }),
						t("settings.enabled")),
				),
				h("div", { style: style.row },
					h("label", { style: style.checkbox },
						h("input", { type: "checkbox", checked: slot.showCredits !== false, disabled, onChange: (event) => void saveRegion({ showCredits: event.target.checked }) }),
						t("settings.showCredits")),
					h("button", { type: "button", style: style.button, disabled, onClick: () => { usage.reload(); models.reload(); status.reload(); } }, t("models.refresh")),
				),
				h("div", null,
					h("div", { style: style.label }, t("usage.title")),
					usage.loading ? h("p", { style: style.sub }, t("usage.loading"))
						: usage.error ? h("p", { style: style.error }, t("usage.error", { message: usage.error }))
						: usageData?.available === false ? h("p", { style: style.sub }, t("usage.noCredential"))
						: usageDoc ? h("div", null,
							h("div", { style: style.row },
								credits ? h("span", null, t("usage.remainingCredits", { remaining: formatNumber(credits.remaining) })) : h("span", null, "—"),
								credits ? h("span", { style: style.sub }, t("usage.total", { total: formatNumber(credits.total) })) : null,
								usageDoc.isQuotaExceeded ? h("span", { style: style.error }, t("usage.exceeded")) : null,
							),
							org ? h("div", { style: style.sub }, t("usage.org", { remaining: formatNumber(org.remaining), cap: formatNumber(org.cap) })) : null,
							...dedicated.map((pkg, index) => h("div", { key: pkg.id || String(index), style: style.sub },
								t("usage.dedicated", {
									name: (pkg.title && (pkg.title.zh ?? pkg.title.en)) || t("usage.dedicatedFallback"),
									remaining: formatNumber(pkg.remaining),
								}),
							)),
							usageDoc.expiresAt ? h("div", { style: style.sub }, t("usage.planExpiresAt", { when: formatTime(usageDoc.expiresAt) })) : null,
						) : h("p", { style: style.sub }, "—"),
				),
				h("div", null,
					h("div", { style: style.label }, t("credentials.title")),
					h("p", { style: style.sub }, t("credentials.source", { source: sourceLabel })),
					h("p", { style: style.sub }, t("credentials.hint")),
					status.data?.envConfigured ? h("p", { style: style.sub }, t("credentials.envHint", { name: region.key === "cn" ? "QODERCN_PERSONAL_ACCESS_TOKEN" : "QODER_PERSONAL_ACCESS_TOKEN" })) : null,
					h("div", { style: style.row },
						h("label", { style: style.field },
							h("span", { style: style.label }, t("credentials.patLabel")),
							h("input", {
								type: "password", autoComplete: "off", spellCheck: false, placeholder: t("credentials.placeholder"),
								value: pat, style: style.input, disabled,
								onChange: (event) => setPat(event.target.value),
							}),
						),
						h("button", { type: "button", style: style.buttonPrimary, disabled: disabled || pat.trim() === "", onClick: () => void savePat("set") }, t("credentials.save")),
						h("button", { type: "button", style: style.button, disabled, onClick: () => void savePat("clear") }, t("credentials.clear")),
					),
				),
				notice ? h("p", { style: notice === t("settings.saveFailed") ? style.error : style.ok }, notice) : null,
				h("div", null,
					h("div", { style: style.label }, t("models.title")),
					models.loading ? h("p", { style: style.sub }, t("models.loading"))
						: models.error ? h("p", { style: style.error }, t("models.error", { message: models.error }))
						: !models.data?.models?.length ? h("p", { style: style.sub }, t("models.empty"))
						: h("div", { style: style.models },
							models.data.models.map((model) => {
								const efforts = model.thinkingEfforts ?? [];
								const canOff = model.supportsThinking && model.canDisableThinking;
								return h("div", { key: model.key, style: style.model },
									h("span", { style: style.modelName }, `${model.displayName} · ${model.key}`),
									h("label", { style: style.row },
										h("span", { style: style.label }, t("models.context")),
										h("select", {
											style: style.select, disabled, value: String(currentContext(model)),
											onChange: (event) => setBudget(model, event.target.value),
										}, (model.contextTiers?.length ? model.contextTiers : [model.contextWindow]).map((tier) => h("option", { key: tier, value: String(tier) }, `${Math.round(tier / 1000)}K`))),
									),
									efforts.length > 0 || canOff ? h("label", { style: style.row },
										h("span", { style: style.label }, t("models.effort")),
										h("select", {
											style: style.select, disabled, value: currentEffort(model),
											onChange: (event) => setEffort(model, event.target.value),
										},
											h("option", { value: "" }, t("models.default")),
											canOff ? h("option", { value: "off" }, t("models.off")) : null,
											efforts.map((effort) => h("option", { key: effort, value: effort }, effort)),
										),
									) : null,
								);
							}),
						),
				),
			);
		}

		function SettingsPage(props) {
			const { t, getScope } = props;
			const scope = getScope?.();
			const style = styles();
			return h("div", { style: style.page },
				h("div", null,
					h("h2", { style: { ...style.title, fontSize: "16px" } }, t("section.title")),
					h("p", { style: style.sub }, t("settings.hint")),
				),
				REGIONS.map((region) => h(RegionPanel, { key: region.key, region, t, scope, style })),
			);
		}

		function CreditPill(props) {
			const { t, scope, region } = props;
			useScope(scope);
			const configured = Number(unwrapVolatile(scope?.getSnapshot?.().value)?.pollMinutes);
			const intervalMs = (Number.isFinite(configured) && configured >= 1 ? configured : 5) * 60000;
			const usage = useJson(`${ROUTE}/usage?region=${region}`, intervalMs);
			const usageDoc = usage.data?.usage;
			const credits = usageDoc?.credits;
			const remaining = credits?.remaining;
			let text;
			if (usage.loading && !usage.data) text = t("composer.loading");
			else if (usage.error) text = t("composer.error");
			else if (usage.data?.available === false) text = t("usage.noCredential");
			else if (typeof remaining === "number") text = `${formatNumber(remaining)} ${t("composer.credits")}`;
			else text = t("composer.error");
			const parts = [];
			if (credits) parts.push(t("usage.remainingCredits", { remaining: formatNumber(credits.remaining) }));
			const org = usageDoc?.orgResourcePackage;
			if (org) parts.push(t("usage.org", { remaining: formatNumber(org.remaining), cap: formatNumber(org.cap) }));
			const title = parts.length > 0 ? parts.join("\n") : text;
			return h("span", {
				title,
				style: {
					display: "inline-flex", alignItems: "center", height: "28px", padding: "0 10px",
					borderRadius: "999px", border: "0.5px solid var(--dsw-alias-border-l3)",
					background: "var(--dsw-alias-bg-module-platform)",
					color: "var(--dsw-alias-label-secondary)", fontSize: "12px", whiteSpace: "nowrap",
				},
			}, text);
		}

		function ComposerCreditsGate(props) {
			const { t, getScope, useProjection } = props;
			const scope = getScope?.();
			useScope(scope);
			const projection = typeof useProjection === "function" ? useProjection("modelSelection") : undefined;
			const provider = (projection?.next ?? projection?.lastUsed)?.provider;
			const region = REGIONS.find((entry) => entry.provider === provider);
			if (!region) return null;
			const slot = slotOf(scope?.getSnapshot?.().value, region.key);
			if (slot.showCredits === false || slot.enabled === false) return null;
			return h(CreditPill, { t, scope, region: region.key });
		}

		function apply(ctx) {
			try {
				ctx.effect(() => ctx.locale.register(NS, LOCALES), "qoder-local: copy");
				const t = ctx.locale.bind(NS);
				const forms = ctx.get("configForms");
				const getScope = () => forms?.get?.(NS);

				ctx.slots.inject("settings.section", () => ctx.slots.register({
					name: "settings.section",
					id: NS,
					order: 30,
					label: () => t("section.label"),
					locale: NS,
					inject: () => ({ t, getScope }),
				}, SettingsPage));

				ctx.slots.inject("conversation.input.right", () => ctx.slots.register({
					name: "conversation.input.right",
					id: "qoder-local-composer-credits",
					order: 4,
					locale: NS,
					inject: () => ({ t, getScope }),
				}, ComposerCreditsGate));
			} catch (error) {
				console.error("[qoder-local] client apply failed:", error);
			}
		}

		exports.apply = apply;
		exports.inject = inject;
		exports.name = name;
		return module.exports;
	},
});
