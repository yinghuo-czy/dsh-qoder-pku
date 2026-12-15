/**
 * Qoder cosy wire protocol primitives.
 *
 * Protocol facts (custom Base64 alphabet and reordering, MD5 request signature,
 * RSA/AES session envelope, device-fingerprint derivation) are a clean-room
 * reimplementation of the publicly observable Qoder desktop client behaviour,
 * matching the wire format documented by the community `qoder2api` project.
 *
 * This module is pure: no network, no filesystem, no DSH imports.
 *
 * @module @local/dsh-connect-qoder-local/cosy
 */
import { createCipheriv, createHash, publicEncrypt, randomBytes, randomUUID } from "node:crypto";

/** Qoder's custom Base64 alphabet (identical to the desktop client's). */
const CUSTOM_ALPHABET = "_doRTgHZBKcGVjlvpC,@aFSx#DPuNJme&i*MzLOEn)sUrthbf%Y^w.(kIQyXqWA!";
const STD_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const s2c = new Map();
const c2s = new Map();
for (let i = 0; i < 64; i += 1) {
  s2c.set(STD_ALPHABET[i], CUSTOM_ALPHABET[i]);
  c2s.set(CUSTOM_ALPHABET[i], STD_ALPHABET[i]);
}
s2c.set("=", "$");
c2s.set("$", "=");

/**
 * Qoder custom Base64: standard Base64, then the `n/3` block rotation, then the
 * custom alphabet (including the custom `$` pad).
 * @param {Uint8Array|Buffer|string} plaintext bytes (or a UTF-8 string) to encode.
 * @returns {string} cosy-encoded text.
 */
export function cosyEncode(plaintext) {
  const std = Buffer.from(plaintext).toString("base64");
  const n = std.length;
  const a = Math.floor(n / 3);
  const rearranged = std.slice(n - a) + std.slice(a, n - a) + std.slice(0, a);
  let out = "";
  for (const ch of rearranged) {
    const mapped = s2c.get(ch);
    if (mapped === undefined) throw new Error(`cosy encode: char out of alphabet: ${ch}`);
    out += mapped;
  }
  return out;
}

/**
 * Decode a cosy-encoded string back to raw bytes (diagnostics and tests only).
 * @param {string} text cosy-encoded text.
 * @returns {Buffer} decoded bytes.
 */
export function cosyDecode(text) {
  let std = "";
  for (const ch of text) {
    const mapped = c2s.get(ch);
    if (mapped === undefined) throw new Error(`cosy decode: char out of alphabet: ${ch}`);
    std += mapped;
  }
  const n = std.length;
  const a = Math.floor(n / 3);
  const original = std.slice(n - a) + std.slice(a, n - a) + std.slice(0, a);
  return Buffer.from(original, "base64");
}

/** RFC1123 UTC timestamp for the legacy signature header. */
export function currentRfc1123Date() {
  return new Date().toUTCString();
}

/** MD5 hex digest of a UTF-8 string. */
export function md5Hex(input) {
  return createHash("md5").update(input, "utf8").digest("hex");
}

/** Base64url SHA-512 digest of a UTF-8 string. */
export function sha512Base64Url(input) {
  return createHash("sha512").update(input, "utf8").digest("base64url");
}

const COSY_APPCODE = "cosy";
const COSY_SECRET_B64 = "d2FyLCB3YXIgbmV2ZXIgY2hhbmdlcw==";

/**
 * Legacy jobToken request signature: `md5("cosy&<secret>&<rfc1123date>")`.
 * @param {string} date RFC1123 timestamp.
 * @returns {string} hex signature.
 */
export function signLegacy(date) {
  return md5Hex(`${COSY_APPCODE}&${COSY_SECRET_B64}&${date}`);
}

/** Qoder gateway RSA public key used to wrap the per-session AES key. */
const SERVER_PUBKEY_PEM = `-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDA8iMH5c02LilrsERw9t6Pv5Nc
4k6Pz1EaDicBMpdpxKduSZu5OANqUq8er4GM95omAGIOPOh+Nx0spthYA2BqGz+l
6HRkPJ7S236FZz73In/KVuLnwI8JJ2CbuJap8kvheCCZpmAWpb/cPx/3Vr/J6I17
XcW+ML9FoCI6AOvOzwIDAQAB
-----END PUBLIC KEY-----`;

/** `cosyVersion` carried inside the signed Bearer payload. */
export const COSY_VERSION = "0.1.43";

/**
 * AES-128-CBC with PKCS#7 padding; the key doubles as the IV (desktop client behaviour).
 * @param {Uint8Array} plain plaintext bytes.
 * @param {Uint8Array} key 16-byte key.
 * @returns {Buffer} ciphertext.
 */
export function aesCbcEncrypt(plain, key) {
  const iv = key;
  const blockSize = 16;
  const padLen = blockSize - (plain.length % blockSize);
  const padded = new Uint8Array(plain.length + padLen);
  padded.set(plain);
  padded.fill(padLen, plain.length);
  const cipher = createCipheriv("aes-128-cbc", key, iv);
  return Buffer.concat([cipher.update(padded), cipher.final()]);
}

/**
 * RSA PKCS#1 v1.5 encryption with the gateway public key.
 * @param {Uint8Array} plain plaintext bytes.
 * @returns {Buffer} ciphertext.
 */
export function rsaEncrypt(plain) {
  return publicEncrypt({ key: SERVER_PUBKEY_PEM, padding: 1 }, Buffer.from(plain));
}

/**
 * Create a fresh cosy session: random 16-char temp key, RSA-wrapped cosyKey,
 * and AES-encrypted identity payload.
 * @param {object} identity identity fields sent to the gateway.
 * @param {string} machineId derived machine id.
 * @param {string} machineToken derived machine token.
 * @param {string} machineType derived machine type.
 * @returns {{tempKey: Uint8Array, cosyKey: string, info: string, identity: object, machineId: string, machineToken: string, machineType: string}} session.
 */
export function newCosySession(identity, machineId, machineToken, machineType) {
  const tempKey = new Uint8Array(Buffer.from(randomBytes(16).toString("hex").slice(0, 16), "utf8"));
  const cosyKey = rsaEncrypt(tempKey).toString("base64");
  const payload = JSON.stringify(identityPayload(identity));
  return {
    tempKey,
    cosyKey,
    info: aesCbcEncrypt(new Uint8Array(Buffer.from(payload, "utf8")), tempKey).toString("base64"),
    identity,
    machineId,
    machineToken,
    machineType,
  };
}

/**
 * Project one identity object into the payload the gateway expects.
 * @param {object} identity identity fields.
 * @returns {object} snake_case payload.
 */
export function identityPayload(identity) {
  return {
    name: identity.name,
    aid: identity.aid,
    uid: identity.uid,
    yx_uid: identity.yx_uid,
    organization_id: identity.organization_id,
    organization_name: identity.organization_name,
    user_type: identity.user_type,
    security_oauth_token: identity.security_oauth_token,
    refresh_token: identity.refresh_token,
  };
}

/**
 * Signed Bearer payload: `{cosyVersion, ideVersion, info, requestId, version}`,
 * keys sorted, standard Base64.
 * @param {string} info encrypted session identity blob.
 * @returns {string} Base64 payload.
 */
export function buildPayloadB64(info) {
  const payload = {
    cosyVersion: COSY_VERSION,
    ideVersion: "",
    info,
    requestId: randomUUID(),
    version: "v1",
  };
  const sorted = Object.fromEntries(Object.entries(payload).sort(([a], [b]) => (a < b ? -1 : 1)));
  return Buffer.from(JSON.stringify(sorted)).toString("base64");
}

/**
 * Request signature: `md5(payloadB64 \n cosyKey \n date \n body \n pathWithoutAlgo)`.
 * @param {string} payloadB64 signed Bearer payload.
 * @param {string} cosyKey RSA-wrapped session key.
 * @param {string} cosyDate unix seconds as text.
 * @param {string} body request body (empty for GET).
 * @param {string} pathSig request path without the `/algo` prefix.
 * @returns {string} hex signature.
 */
export function signRequest(payloadB64, cosyKey, cosyDate, body, pathSig) {
  return md5Hex(`${payloadB64}\n${cosyKey}\n${cosyDate}\n${body}\n${pathSig}`);
}

/**
 * Assemble the Authorization header value.
 * @param {string} payloadB64 signed Bearer payload.
 * @param {string} sig request signature.
 * @returns {string} `Bearer COSY.<payload>.<sig>`.
 */
export function composeBearer(payloadB64, sig) {
  return `Bearer COSY.${payloadB64}.${sig}`;
}

/**
 * Derive the signing path from a full URL: strip the `/algo` prefix and the query.
 * @param {string} fullUrl absolute request URL.
 * @returns {string} signing path.
 */
export function pathSigFrom(fullUrl) {
  let path;
  try {
    path = new URL(fullUrl).pathname;
  } catch {
    path = fullUrl;
  }
  return path.startsWith("/algo") ? path.slice(5) : path;
}

function saltedSeed(seed, installSalt) {
  return installSalt ? `${seed}|salt:${installSalt}` : seed;
}

function deriveId(seed, salt, installSalt) {
  return md5Hex(`${salt}:${saltedSeed(seed, installSalt)}`);
}

/**
 * Derive the device fingerprint from the account uid (falling back to the
 * credential when no uid is known yet).
 * @param {string} uid account uid.
 * @param {string} credential raw credential, used only when uid is empty.
 * @param {string} [installSalt] optional installation salt.
 * @returns {{machineId: string, machineType: string, machineToken: string}} fingerprint.
 */
export function deriveFingerprint(uid, credential, installSalt) {
  const seed = uid !== "" ? uid : `cred:${credential}`;
  return {
    machineId: deriveId(seed, "machine", installSalt),
    machineType: deriveId(seed, "machinetype", installSalt).slice(0, 18),
    machineToken: sha512Base64Url(`machinetoken:${saltedSeed(seed, installSalt)}`).slice(0, 43),
  };
}

/** cosy client identity headers; both must change together (upstream gates the catalogue on them). */
export const COSY_CLIENT_TYPE = "10";
export const COSY_VERSION_HEADER = "1.1.69";

/** Common headers for cosy-facing requests (chat + model list). */
export const DEFAULT_HEADERS = {
  "cosy-data-policy": "agree",
  "content-type": "application/json",
  "cosy-clienttype": COSY_CLIENT_TYPE,
  "login-version": "v2",
  "user-agent": "Go-http-client/2.0",
  "cosy-scene": "assistant",
  "cosy-business-product": "ide",
  "cosy-business-type": "agent",
};

/** sash-facing client identity (usage endpoint). */
export const SASH_CLIENT_TYPE = "10";
export const SASH_USER_AGENT = "Qoder";
