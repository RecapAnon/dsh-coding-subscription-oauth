/** Compatibility facade — implementation lives in published `dsh-coding-oauth-core`. */
import type { GatewayStreamPart as CoreGatewayStreamPart } from "dsh-coding-oauth-core/gateway-protocol";
export type { GatewayChatMessage, GatewayCompletionRequest, GatewayThinkingLevel, GatewayTool, GatewayToolCall, } from "dsh-coding-oauth-core/gateway-protocol";
export { isThinkingLevel } from "dsh-coding-oauth-core/gateway-protocol";
/** Provider-reported token usage. `input` excludes cache reads and writes. */
export interface GatewayTokenUsage {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    reasoning?: number;
    totalTokens: number;
}
export type GatewayStreamPart = Exclude<CoreGatewayStreamPart, {
    type: "done";
}> | {
    type: "done";
    finish: "stop" | "tool_calls" | "length";
    usage?: GatewayTokenUsage;
};
//# sourceMappingURL=gateway-protocol.d.ts.map