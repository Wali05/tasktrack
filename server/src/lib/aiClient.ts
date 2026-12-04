import { z } from "zod";
import { env } from "../config/env.js";

/*
 * Minimal client for an OpenAI-compatible POST {AI_BASE_URL}/chat/completions.
 *
 * Never throws: every failure becomes a reason code, so callers can fall back. The API
 * key is only placed in the Authorization header of the request to AI_BASE_URL; it is
 * never logged and never included in results or errors.
 */

export const AI_TIMEOUT_MS = 8_000;

export type AiFailureReason =
  | "not_configured"
  | "timeout"
  | "network_error"
  | "provider_error" // non-2xx
  | "invalid_response"; // not JSON / unexpected envelope

export type ChatResult =
  | { ok: true; content: string }
  | { ok: false; reason: AiFailureReason; status?: number };

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

// Only the fields we use; providers add others, so the envelope isn't strict.
const envelopeSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
});

export async function chatCompletion(
  messages: ChatMessage[],
  options: { maxTokens: number; temperature: number },
): Promise<ChatResult> {
  const config = env.ai;
  if (!config) return { ok: false, reason: "not_configured" };

  let res: Response;
  const signal = AbortSignal.timeout(AI_TIMEOUT_MS); // covers connect, headers and body
  try {
    res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        messages,
        max_tokens: options.maxTokens,
        temperature: options.temperature,
      }),
      signal,
      redirect: "error", // don't forward the Authorization header anywhere else
    });
  } catch {
    return { ok: false, reason: signal.aborted ? "timeout" : "network_error" };
  }

  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, reason: "provider_error", status: res.status };
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, reason: signal.aborted ? "timeout" : "invalid_response" };
  }

  const parsed = envelopeSchema.safeParse(body);
  if (!parsed.success) return { ok: false, reason: "invalid_response" };
  return { ok: true, content: parsed.data.choices[0]!.message.content };
}
