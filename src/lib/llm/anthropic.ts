import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { costUsd } from "@/lib/budget";
import { INJECTION_GUARD, promptHash, renderPrompt, type ModelProvider } from "./provider";

/** Real provider. Only constructed when ANTHROPIC_API_KEY is set; always used through budgeted(). */
export function anthropicProvider(apiKey: string): ModelProvider {
  const client = new Anthropic({ apiKey, maxRetries: 2 });
  return {
    name: "anthropic",
    async structured(req) {
      const system = `${req.system}\n\n${INJECTION_GUARD}`;
      const res = await client.messages.parse({
        model: req.model,
        max_tokens: req.maxOutputTokens,
        system,
        messages: [{ role: "user", content: renderPrompt(req.task, req.untrustedDocument) }],
        output_config: { format: zodOutputFormat(req.schema), effort: "low" },
      });
      if (res.stop_reason === "refusal") throw new Error("model declined the request");
      if (res.stop_reason === "max_tokens") throw new Error("model output truncated");
      if (res.parsed_output == null) throw new Error("model output did not match schema");
      const inputTokens = res.usage.input_tokens;
      const outputTokens = res.usage.output_tokens;
      return {
        output: res.parsed_output,
        inputTokens,
        outputTokens,
        costUsd: costUsd(req.model, inputTokens, outputTokens),
        model: req.model,
        promptHash: promptHash(req.system, req.task),
      };
    },
  };
}
