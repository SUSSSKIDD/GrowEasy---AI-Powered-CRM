import { AiProvider } from "../ai-provider.interface";
import { RawCsvRow } from "../../../types/crm-record";
import { BatchMeta, buildMessages } from "../prompts/prompt-builder";
import { CRM_BATCH_RESPONSE_JSON_SCHEMA } from "../schema/crm-json-schema";
import { env } from "../../../config/env";
import { AiProviderError } from "../../../utils/error";

export class OpenAiProvider implements AiProvider {
  private readonly apiKey: string;
  private readonly model: string;

  constructor() {
    if (!env.OPENAI_API_KEY) {
      throw new Error("Missing OPENAI_API_KEY environment variable");
    }
    this.apiKey = env.OPENAI_API_KEY;
    this.model = env.OPENAI_MODEL;
  }

  async mapBatch(
    headers: string[],
    rows: RawCsvRow[],
    meta: BatchMeta
  ): Promise<string> {
    const messages = buildMessages(headers, rows, meta);

    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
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
            json_schema: {
              name: "crm_batch_response",
              strict: true,
              schema: CRM_BATCH_RESPONSE_JSON_SCHEMA,
            },
          },
          temperature: 0.1,
          max_tokens: 2048,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`OpenAI API responded with status ${response.status}: ${errorText}`);
      }

      const data = (await response.json()) as any;
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("Empty response from OpenAI model");
      }

      return content;
    } catch (error) {
      throw new AiProviderError((error as Error).message);
    }
  }
}
