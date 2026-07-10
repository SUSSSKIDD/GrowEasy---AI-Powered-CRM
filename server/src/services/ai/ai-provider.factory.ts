import { env } from "../../config/env";
import { AiProvider } from "./ai-provider.interface";
import { OpenAiProvider } from "./providers/openai.provider";
import { GeminiProvider } from "./providers/gemini.provider";
import { GrokProvider } from "./providers/grok.provider";
import { OpenRouterProvider } from "./providers/openrouter.provider";

export function getAiProvider(): AiProvider {
  const provider = env.AI_PROVIDER;

  switch (provider) {
    case "openai":
      return new OpenAiProvider();
    case "gemini":
      return new GeminiProvider();
    case "grok":
      return new GrokProvider();
    case "openrouter":
      return new OpenRouterProvider();
    default:
      throw new Error(`Unsupported AI provider: ${provider}`);
  }
}
