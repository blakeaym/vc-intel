import type { ModelProvider } from "./provider";
import { promptHash } from "./provider";

/**
 * Deterministic stand-in used in tests and whenever paid calls are disabled.
 * It never invents content: callers supply canned outputs, otherwise it throws.
 */
export function offlineProvider(canned: Record<string, unknown> = {}): ModelProvider {
  return {
    name: "offline",
    async structured(req) {
      if (!(req.operation in canned)) throw new Error(`offline provider has no output for ${req.operation}`);
      const output = req.schema.parse(canned[req.operation]);
      return { output, inputTokens: 0, outputTokens: 0, costUsd: 0, model: "offline", promptHash: promptHash(req.system, req.task) };
    },
  };
}
