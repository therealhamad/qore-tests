export function toHexSafe(b: Uint8Array): string {
  return "0x" + Buffer.from(b).toString("hex");
}

export function toHex(b: Uint8Array): string {
  return toHexSafe(b);
}
