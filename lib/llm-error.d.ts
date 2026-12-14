import { LlmError, type LlmErrorOptions } from "@deepseek-ai/dsh-llm";
/**
 * Build an LLM error carrying a plugin-owned failure code.
 *
 * DSH 0.3 narrowed the `LlmError` constructor to built-in failure codes; the
 * public `LlmError.fromFailure` path accepts provider codes outside that set
 * and keeps the exact code on the error.
 */
export declare function codingOAuthLlmError(message: string, code: string, options?: LlmErrorOptions): LlmError;
//# sourceMappingURL=llm-error.d.ts.map