import { AiProvider } from "../ai-provider.interface";
import { RawCsvRow } from "../../../types/crm-record";
import { BatchMeta, buildMessages } from "../prompts/prompt-builder";
import { CRM_BATCH_RESPONSE_JSON_SCHEMA } from "../schema/crm-json-schema";
import { env } from "../../../config/env";
import { AiProviderError } from "../../../utils/error";

export class GeminiProvider implements AiProvider {
  private readonly apiKey: string;
  private readonly model: string;

  constructor() {
    if (!env.GEMINI_API_KEY) {
      throw new Error("Missing GEMINI_API_KEY environment variable");
    }
    this.apiKey = env.GEMINI_API_KEY;
    this.model = env.GEMINI_MODEL;
  }

  async mapBatch(
    headers: string[],
    rows: RawCsvRow[],
    meta: BatchMeta
  ): Promise<string> {
    const messages = buildMessages(headers, rows, meta);

    const systemMessages = messages.filter((m) => m.role === "system");
    const systemInstruction = systemMessages.map((m) => m.content).join("\n\n");
    const userMessage = messages.find((m) => m.role === "user")?.content || "";

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [{ text: userMessage }],
            },
          ],
          systemInstruction: {
            parts: [{ text: systemInstruction }],
          },
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: CRM_BATCH_RESPONSE_JSON_SCHEMA,
            temperature: 0.1,
            maxOutputTokens: 2048,
          },
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Gemini API responded with status ${response.status}: ${errorText}`);
      }

      const data = (await response.json()) as any;
      const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!content) {
        throw new Error("Empty response from Gemini model");
      }

      return content;
    } catch (error) {
      throw new AiProviderError((error as Error).message);
    }
  }
}
