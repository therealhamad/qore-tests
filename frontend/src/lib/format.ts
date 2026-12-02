/** Formatting helpers shared by client and server components. */

export function shortAddress(address: string, size = 6): string {
  if (!address) return "";
  if (address.length <= size * 2 + 2) return address;
  return `${address.slice(0, size + 2)}…${address.slice(-size)}`;
}

export function shortHash(hash: string | null | undefined, size = 10): string {
  if (!hash) return "—";
  if (hash.length <= size * 2 + 2) return hash;
  return `${hash.slice(0, size + 2)}…${hash.slice(-size)}`;
}

/** USDC-style 6-decimal micro units → "$1,234.56". */
export function formatMicros(micros: string, symbol = "USD"): string {
  const value = BigInt(micros);
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0").slice(0, 2);
  const s = `${whole.toLocaleString("en-US")}.${frac}`;
  return `${neg ? "-" : ""}$${s}${symbol !== "USD" ? ` ${symbol}` : ""}`;
}

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function titleCase(s: string): string {
  return s.replace(/(^|[\s-])(\p{L})/gu, (m, p1, p2) => p1 + p2.toUpperCase());
}
