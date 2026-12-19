// Compare full structured values across independent Workers without moving them to the UI.
// Strict fingerprints deliberately fail closed on nonportable or ambiguous values.
export async function fingerprint(value: unknown): Promise<string> {
  let nodes = 0;
  function encode(x: unknown, depth = 0): unknown {
    if (++nodes > 1_000_000 || depth > 96) throw Error("Structured value exceeds the comparison budget");
    if (typeof x === "number") {
      if (!Number.isFinite(x) || (Number.isInteger(x) && !Number.isSafeInteger(x)))
        throw Error("Non-finite or unsafe number. Use BigInt for exact integers.");
      if (Number.isInteger(x)) return Object.is(x, -0) ? 0 : x;
      const q = Math.round(x * 1e9) / 1e9;
      return Object.is(q, -0) ? 0 : q;
    }
    if (x === undefined) return ["undefined"];
    if (typeof x === "bigint") return ["bigint", String(x)];
    if (x === null || typeof x === "boolean" || typeof x === "string") return x;
    const next = (v: unknown) => encode(v, depth + 1);
    if (Array.isArray(x)) return ["array", Array.from(x, next)];
    if (x instanceof Date) return ["date", x.toISOString()];
    if (x instanceof RegExp) return ["regexp", x.source, x.flags];
    if (ArrayBuffer.isView(x)) {
      const data = x instanceof DataView ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : x;
      return [x.constructor.name, Array.from(data as unknown as ArrayLike<unknown>, next)];
    }
    if (x instanceof Set || x instanceof Map) {
      const items = x instanceof Map ? Array.from(x.entries()) : Array.from(x);
      return [x instanceof Map ? "map" : "set", items.map(v => JSON.stringify(next(v))).sort()];
    }
    if (typeof x === "object" && [null, Object.prototype].includes(Object.getPrototypeOf(x))) {
      return ["object", Object.keys(x).sort().map(k => [k, next((x as Record<string, unknown>)[k])])];
    }
    throw Error("Unsupported result. Use synchronous functions and structured data.");
  }
  const bytes = new TextEncoder().encode(JSON.stringify(encode(value)));
  if (bytes.length > 8_388_608) throw Error("Comparison payload exceeds 8 MiB");
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, "0")).join("");
}
