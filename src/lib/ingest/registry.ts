import type { SourceAdapter } from "./types";
import { arxivAdapter } from "./adapters/arxiv";
import { openalexAdapter } from "./adapters/openalex";
import { githubAdapter } from "./adapters/github";

export function adapterFor(key: string, env: NodeJS.ProcessEnv = process.env): SourceAdapter {
  switch (key) {
    case "arxiv":
      return arxivAdapter();
    case "openalex":
      return openalexAdapter({ apiKey: env.OPENALEX_API_KEY || undefined, mailto: env.OPENALEX_MAILTO || undefined });
    case "github":
      return githubAdapter({ token: env.GITHUB_TOKEN || undefined });
    default:
      throw new Error(`no adapter for source ${key}`);
  }
}
