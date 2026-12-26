// Apply the same limited credential masking in Atlas and its standalone
// Claude hook. Hosts still need to keep secrets out of conversation.
export function redact(s: string) {
  return s
    .replace(
      /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|ta_[A-Za-z0-9_-]{30,})\b/g,
      "[REDACTED_CREDENTIAL]",
    )
    .replace(/\b(Bearer\s+)[A-Za-z0-9_.-]{16,}/gi, "$1[REDACTED_CREDENTIAL]")
    .replace(
      /\b((?:api[_-]?key|password|access[_-]?token|refresh[_-]?token)["']?\s*[=:]\s*)(["']?)[^\s,"'}]+/gi,
      "$1$2[REDACTED_CREDENTIAL]",
    );
}

// Only forward a masked fragment that also occurs at the same end of
// the masked whole message. Cutting through a key or a token can hide
// the very syntax needed for recognition. Never widen the source window.
export function maskedPreview(text: string, limit: number, end: "head" | "tail") {
  const tail = end === "tail";
  const part = tail ? text.slice(-limit) : text.slice(0, limit);
  const masked = redact(part);
  if (part !== text) {
    const whole = redact(text);
    if (!(tail ? whole.endsWith(masked) : whole.startsWith(masked))) return;
  }
  return tail ? masked.slice(-limit) : masked.slice(0, limit);
}

export const messagePartSize = 90_000;
const marker = "[REDACTED_CREDENTIAL]";

// Keep the transport's original UTF-16 boundaries for admission checks
// and upgrades, even when a replacement moves a later part. On the wire
// also keep a whole marker together so a second mask remains a no-op.
function split(text: string, masked: boolean, refused: (part: string) => boolean) {
  const parts: string[] = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + messagePartSize);
    if (end < text.length) {
      if (/[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
      if (masked) {
        const span = marker.length - 1;
        const offset = text.slice(end - span, end + span).indexOf(marker);
        if (offset >= 0) end += offset - span;
      }
    }
    const part = text.slice(start, end);
    if (refused(part)) return [];
    parts.push(part);
    start = end;
  }
  return parts;
}

export function captureParts(text: string, refused: (part: string) => boolean) {
  const raw = split(text, false, refused);
  if (!raw.length) return { pieces: [] };
  const masked = redact(text);
  if (masked === text && !text.includes(marker)) return { pieces: raw };
  return { pieces: split(masked, true, refused), original: raw };
}
