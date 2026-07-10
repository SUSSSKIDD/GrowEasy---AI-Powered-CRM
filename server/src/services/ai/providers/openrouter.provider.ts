import { AiProvider } from "../ai-provider.interface";
import { RawCsvRow } from "../../../types/crm-record";
import { BatchMeta, buildMessages } from "../prompts/prompt-builder";
import { CRM_BATCH_RESPONSE_JSON_SCHEMA } from "../schema/crm-json-schema";
import { env } from "../../../config/env";
import { AiProviderError } from "../../../utils/error";

export class OpenRouterProvider implements AiProvider {
  private readonly apiKey: string;
  private readonly model: string;

  constructor() {
    if (!env.OPENROUTER_API_KEY) {
      throw new Error("Missing OPENROUTER_API_KEY environment variable");
    }
    this.apiKey = env.OPENROUTER_API_KEY;
    this.model = env.OPENROUTER_MODEL;
  }

  async mapBatch(
    headers: string[],
    rows: RawCsvRow[],
    meta: BatchMeta
  ): Promise<string> {
    const messages = buildMessages(headers, rows, meta);

    try {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          response_format: {
            type: "json_schema",
            schema: CRM_BATCH_RESPONSE_JSON_SCHEMA,
          },
          temperature: 0.1,
          max_tokens: 2048,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`OpenRouter API responded with status ${response.status}: ${errorText}`);
      }

      const data = (await response.json()) as any;
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("Empty response from OpenRouter model");
      }

      return content;
    } catch (error) {
      throw new AiProviderError((error as Error).message);
    }
  }
}
