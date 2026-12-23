const enc = new TextEncoder();
const dec = new TextDecoder();

export function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return btoa(String.fromCharCode(...view))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(normalized), (c) => c.charCodeAt(0));
}

export function randomToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256(value: string): Promise<string> {
  return base64url(await crypto.subtle.digest("SHA-256", enc.encode(value)));
}

async function aesKey(secret: string): Promise<CryptoKey> {
  const raw = fromBase64(secret);
  if (raw.length !== 32) throw new Error("TOKEN_KEY precisa ter 32 bytes em base64");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** Identifica a chave sem revelá-la, para saber com qual um texto foi cifrado. */
const keyId = async (secret: string) => (await sha256(`key-id:${secret}`)).slice(0, 8);

/**
 * AES-GCM. `context` amarra o texto cifrado ao dono: trocar de linha faz a leitura falhar.
 * Formato: `idDaChave.iv.dados`.
 */
export async function encrypt(secret: string, context: string, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(context) },
    await aesKey(secret),
    enc.encode(plain),
  );
  return `${await keyId(secret)}.${base64url(iv)}.${base64url(data)}`;
}

/** Aceita a chave atual e, durante uma troca, a anterior. `stale` pede para cifrar de novo. */
export async function decrypt(
  secrets: { current: string; previous?: string },
  context: string,
  sealed: string,
): Promise<{ plain: string; stale: boolean }> {
  const [id, iv, data] = sealed.split(".");
  const stale = id !== (await keyId(secrets.current));
  const secret = stale ? secrets.previous : secrets.current;
  if (!secret || (stale && id !== (await keyId(secret)))) throw new Error("token cifrado com uma chave desconhecida");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(iv ?? ""), additionalData: enc.encode(context) },
    await aesKey(secret),
    fromBase64(data ?? ""),
  );
  return { plain: dec.decode(plain), stale };
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET precisa ter 32 caracteres ou mais");
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

/** Valor assinado e com validade, para cookies. Nao e cifrado. */
export async function sign(secret: string, purpose: string, payload: object, ttlSeconds: number): Promise<string> {
  const body = base64url(enc.encode(JSON.stringify({ ...payload, exp: Date.now() + ttlSeconds * 1000 })));
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(`${purpose}.${body}`));
  return `${body}.${base64url(mac)}`;
}

export async function verify<T>(secret: string, purpose: string, value: string | undefined): Promise<T | null> {
  const [body, mac] = (value ?? "").split(".");
  if (!body || !mac) return null;
  try {
    const ok = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      fromBase64(mac),
      enc.encode(`${purpose}.${body}`),
    );
    if (!ok) return null;
    const payload = JSON.parse(dec.decode(fromBase64(body))) as T & { exp: number };
    return payload.exp > Date.now() ? payload : null;
  } catch {
    return null;
  }
}
