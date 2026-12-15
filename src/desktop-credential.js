/**
 * Read the Qoder desktop app's local login state.
 *
 * Windows layout (per region):
 *   %APPDATA%\com.qodercn.app.stable  (CN)
 *   %APPDATA%\com.qoder.app.stable    (Global)
 *   auth.v1.dat            Chromium OSCrypt v10 (AES-256-GCM)
 *   Local State            DPAPI-protected AES key under os_crypt.encrypted_key
 *   auth.machine-id        machine id used for device-token refresh
 *
 * Nothing here writes to the desktop app's files.
 */
import { execFile } from "node:child_process";
import { createDecipheriv } from "node:crypto";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const APP_DIRS = {
  cn: ["com.qodercn.app.stable", "com.qoder.app.stable"],
  global: ["com.qoder.app.stable", "com.qodercn.app.stable"],
};

const PS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -AssemblyName System.Security",
  "$blob = [Convert]::FromBase64String($env:QODER_DPAPI_BLOB)",
  "$key = [System.Security.Cryptography.ProtectedData]::Unprotect($blob, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
  "[Convert]::ToBase64String($key)",
].join("; ");
const PS_ENCODED = Buffer.from(PS_SCRIPT, "utf16le").toString("base64");

/** Errors from the desktop credential reader. Messages never contain token material. */
export class DesktopCredentialError extends Error {
  constructor(message, code = "DESKTOP_CREDENTIAL_UNAVAILABLE") {
    super(message);
    this.name = "DesktopCredentialError";
    this.code = code;
  }
}

async function unprotectDpapi(blobB64) {
  let stdout;
  try {
    ({ stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", PS_ENCODED], {
      env: { ...process.env, QODER_DPAPI_BLOB: blobB64 },
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 1024 * 1024,
    }));
  } catch (error) {
    throw new DesktopCredentialError(`DPAPI unprotect failed: ${String(error?.message ?? error).slice(0, 160)}`, "DPAPI_FAILED");
  }
  const key = Buffer.from(String(stdout).trim(), "base64");
  if (key.length !== 32) throw new DesktopCredentialError("DPAPI key has unexpected length", "DPAPI_FAILED");
  return key;
}

async function decryptV10(data, key) {
  if (data.length < 3 + 12 + 16 || data.subarray(0, 3).toString("latin1") !== "v10") {
    throw new DesktopCredentialError("Unsupported auth.v1.dat format", "DECRYPT_FAILED");
  }
  const nonce = data.subarray(3, 15);
  const ciphertext = data.subarray(15, data.length - 16);
  const tag = data.subarray(data.length - 16);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    return JSON.parse(plain);
  } catch (error) {
    throw new DesktopCredentialError(`auth.v1.dat decrypt failed: ${String(error?.message ?? error).slice(0, 120)}`, "DECRYPT_FAILED");
  }
}

function authDirOf(region) {
  const appdata = process.env.APPDATA ?? "";
  if (!appdata) return undefined;
  return APP_DIRS[region] ?? APP_DIRS.cn;
}

/** Locate the first existing machine-id file for a region. */
export async function readDesktopMachineId(region) {
  const dirs = authDirOf(region);
  if (!dirs) return "";
  for (const dir of dirs) {
    try {
      const value = (await fs.readFile(join(process.env.APPDATA, dir, "auth.machine-id"), "utf8")).trim();
      if (value) return value;
    } catch {
      // try the next directory
    }
  }
  return "";
}

const cache = new Map();

function cacheStampOf(region) {
  return cache.get(region);
}

/**
 * Read and decrypt the desktop login state.
 * @param {"cn"|"global"} region
 * @returns {Promise<{source:"desktop", accessToken:string, refreshToken:string, expiresAtMs?:number, refreshTokenExpiresAtMs?:number, machineId:string, user?:{id:string,name:string,email?:string}, appDir:string}>}
 * @throws {DesktopCredentialError} when the app is absent or the state cannot be decrypted.
 */
export async function readDesktopAuth(region) {
  const dirs = authDirOf(region);
  if (!dirs) throw new DesktopCredentialError("APPDATA is not available", "NO_APPDATA");
  let lastError;
  for (const dir of dirs) {
    const base = join(process.env.APPDATA, dir);
    try {
      const authPath = join(base, "auth.v1.dat");
      const statePath = join(base, "Local State");
      const [authStat, stateStat] = await Promise.all([fs.stat(authPath), fs.stat(statePath)]);
      const stamp = `${dir}|${authStat.mtimeMs}|${authStat.size}|${stateStat.mtimeMs}|${stateStat.size}`;
      const cached = cacheStampOf(region);
      if (cached && cached.dir === dir && cached.stamp === stamp) return cached.value;

      const localState = JSON.parse(await fs.readFile(statePath, "utf8"));
      const rawKey = Buffer.from(String(localState?.os_crypt?.encrypted_key ?? ""), "base64");
      if (rawKey.length <= 5 || rawKey.subarray(0, 5).toString("latin1") !== "DPAPI") {
        throw new DesktopCredentialError("Local State has no DPAPI key", "NO_KEY");
      }
      const key = await unprotectDpapi(rawKey.subarray(5).toString("base64"));
      const data = await fs.readFile(authPath);
      const parsed = await decryptV10(data, key);
      const accessToken = typeof parsed.token === "string" ? parsed.token : "";
      const refreshToken = typeof parsed.refreshToken === "string" ? parsed.refreshToken : "";
      if (!accessToken && !refreshToken) throw new DesktopCredentialError("auth.v1.dat has no token", "NO_TOKEN");
      const machineId = await readDesktopMachineId(region);
      const value = {
        source: "desktop",
        appDir: dir,
        accessToken,
        refreshToken,
        expiresAtMs: parseTime(parsed.expiresAt),
        refreshTokenExpiresAtMs: parseTime(parsed.refreshTokenExpiresAt),
        machineId,
        user: parsed.user && typeof parsed.user === "object" ? {
          id: String(parsed.user.id ?? ""),
          name: String(parsed.user.name ?? ""),
          email: typeof parsed.user.email === "string" ? parsed.user.email : undefined,
        } : undefined,
      };
      cache.set(region, { dir, stamp, value });
      return value;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof DesktopCredentialError
    ? lastError
    : new DesktopCredentialError("Qoder desktop login state was not found", "NOT_FOUND");
}

function parseTime(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value < 1e12 ? value * 1000 : value;
  if (typeof value === "string" && value !== "") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/**
 * Exchange a desktop refresh token for a device token. The desktop app's own
 * files are left untouched; the refreshed values live in memory only.
 * @param {string} openapi region OpenAPI base URL.
 * @param {string} refreshToken `drt-...` token.
 * @param {string} machineId machine id from auth.machine-id.
 * @param {Record<string,string>} headers attribution headers.
 * @param {AbortSignal} [signal]
 */
export async function refreshDesktopToken(openapi, refreshToken, machineId, headers = {}, signal) {
  let response;
  try {
    response = await fetch(`${openapi}/api/v1/deviceToken/refresh`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken, machine_id: machineId }),
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new DesktopCredentialError(`Desktop token refresh failed: ${String(error?.message ?? error).slice(0, 160)}`, "REFRESH_FAILED");
  }
  const text = await response.text();
  if (response.status !== 200) {
    throw new DesktopCredentialError(`Desktop token refresh failed: HTTP ${response.status}`, response.status === 401 || response.status === 403 ? "REFRESH_REJECTED" : "REFRESH_FAILED");
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new DesktopCredentialError("Desktop token refresh returned non-JSON", "REFRESH_FAILED");
  }
  const accessToken = typeof data.device_token === "string" ? data.device_token : "";
  if (!accessToken) throw new DesktopCredentialError("Desktop token refresh returned no device_token", "REFRESH_FAILED");
  return {
    accessToken,
    refreshToken: typeof data.refresh_token === "string" && data.refresh_token ? data.refresh_token : refreshToken,
    expiresAtMs: parseTime(data.expires_at) ?? Date.now() + 30 * 60 * 1000,
  };
}
