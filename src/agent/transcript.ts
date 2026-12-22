import type { ModelMessage, ToolResultPart } from "./sdkTypes";
import type { AgentToolResult } from "./types";

/** The longest tool result repeated in a transcript. The agent can run the tool again. */
const MAX_RESULT_CHARS = 20_000;

function stringify(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** What a tool result in the chat history says, as the agent should hear it. */
export function toToolResult(part: ToolResultPart): AgentToolResult {
  const output = part.output;
  switch (output.type) {
    case "text":
      return { content: output.value };
    case "json":
      return { content: stringify(output.value) };
    case "error-text":
      return { content: output.value, isError: true };
    case "error-json":
      return { content: stringify(output.value), isError: true };
    case "execution-denied":
      return {
        content: output.reason
          ? `The user did not allow this: ${output.reason}`
          : "The user did not allow this.",
        isError: true,
      };
    case "content":
      return {
        content: output.value
          .map((item) => (item.type === "text" ? item.text : `[${item.type}]`))
          .join("\n"),
      };
    default:
      return { content: stringify(output) };
  }
}

/** The text of a user message, or undefined if it has anything but text. */
export function userText(message: ModelMessage): string | undefined {
  if (message.role !== "user") return undefined;
  if (message.content.some((part) => part.type !== "text")) return undefined;
  return message.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("\n");
}

/**
 * Writes part of a conversation out as plain text, for an agent that was not
 * there for it: a new session picking up an older chat, or things that
 * happened in the chat while the agent waited.
 */
export function renderTranscript(messages: ModelMessage[]): string {
  const lines: string[] = [];

  for (const message of messages) {
    if (message.role === "system") continue;

    if (message.role === "user") {
      const text = message.content
        .map((part) => (part.type === "text" ? part.text : `[${part.type}]`))
        .join("\n");
      lines.push(`User: ${text}`);
      continue;
    }

    for (const part of message.content) {
      switch (part.type) {
        case "text":
          if (part.text.trim()) lines.push(`Assistant: ${part.text}`);
          break;
        case "tool-call":
          lines.push(
            `Assistant called the tool ${part.toolName} with: ${stringify(part.input)}`,
          );
          break;
        case "tool-result": {
          const result = toToolResult(part);
          const content =
            result.content.length > MAX_RESULT_CHARS
              ? `${result.content.slice(0, MAX_RESULT_CHARS)}\n[result cut short]`
              : result.content;
          lines.push(
            `${result.isError ? "Error from" : "Result of"} ${part.toolName}: ${content}`,
          );
          break;
        }
        // Reasoning, files and approval records say nothing the agent needs.
      }
    }
  }

  return lines.join("\n\n");
}
