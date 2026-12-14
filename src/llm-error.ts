import { LlmError, type LlmErrorOptions, type LlmFailure } from "@deepseek-ai/dsh-llm";

/**
 * Build an LLM error carrying a plugin-owned failure code.
 *
 * DSH 0.3 narrowed the `LlmError` constructor to built-in failure codes; the
 * public `LlmError.fromFailure` path accepts provider codes outside that set
 * and keeps the exact code on the error.
 */
export function codingOAuthLlmError(message: string, code: string, options?: LlmErrorOptions): LlmError {
	const failure: LlmFailure = {
		message,
		code,
		...(options?.status === undefined ? {} : { status: options.status }),
		...(options?.providerRetryAfterMs === undefined ? {} : { providerRetryAfterMs: options.providerRetryAfterMs }),
		...(options?.requestId === undefined ? {} : { requestId: options.requestId }),
		...(options?.offloadImages === undefined ? {} : { offloadImages: options.offloadImages }),
	};
	return LlmError.fromFailure(failure, options);
}
