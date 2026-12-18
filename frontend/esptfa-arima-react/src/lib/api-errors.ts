const MESSAGE_KEYS = ["detail", "error", "message"] as const;

const findMessage = (value: unknown): string | null => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const message = findMessage(item);
      if (message) return message;
    }
    return null;
  }

  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of MESSAGE_KEYS) {
      const message = findMessage(record[key]);
      if (message) return message;
    }
    for (const nested of Object.values(record)) {
      const message = findMessage(nested);
      if (message) return message;
    }
  }

  return null;
};

/**
 * Extracts a human-readable message from a DRF error response while keeping
 * network or unexpected failures on the caller-provided fallback.
 */
export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "response" in error) {
    const response = (error as { response?: { data?: unknown } }).response;
    const message = findMessage(response?.data);
    if (message) return message;
  }
  return fallback;
}
