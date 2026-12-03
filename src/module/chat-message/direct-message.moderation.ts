import { domainToASCII } from "node:url";
import { config } from "@/config.js";

export type DirectModeration = {
  verdict: "allow" | "deny";
  reason: string | null;
  flagged: boolean;
};
const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\p{Cf}/gu, "");
const deny = (reason: string): DirectModeration => ({ verdict: "deny", reason, flagged: true });

/** Authoritative direct-chat checks; no caller-supplied verdict is accepted. */
export function moderateDirectMessage(
  message: string,
  blacklist: readonly string[] = config.chat.directBlacklist,
  whitelist: readonly string[] = config.chat.directAdvertisementWhitelist,
): DirectModeration {
  const normalized = normalize(message);
  if (blacklist.some((term) => term.trim() && normalized.includes(normalize(term.trim()))))
    return deny("blacklist");
  const allowed = whitelist
    .map((domain) => domainToASCII(domain.trim().toLowerCase()))
    .filter(Boolean);
  for (const host of normalized.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi) ?? []) {
    const ascii = domainToASCII(host);
    if (!allowed.some((domain) => ascii === domain || ascii.endsWith(`.${domain}`)))
      return deny("advertisement");
  }
  for (const value of normalized.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ?? []) {
    const octets = value.split(".").map(Number);
    if (octets.some((octet) => octet > 255)) continue;
    const [first, second] = octets;
    if (!(
      first === 0 ||
      first === 10 ||
      first === 127 ||
      (first === 172 && second! >= 16 && second! <= 31) ||
      (first === 192 && second === 168) ||
      (first === 169 && second === 254)
    ))
      return deny("advertisement");
  }
  return { verdict: "allow", reason: null, flagged: false };
}
