/** Usage quota progress bar with threshold-based color. */

import { hintStyle } from "../styles.ts";

export interface ProgressBarProps {
	/** 0–100 used percentage. */
	value: number;
	label?: string;
	meta?: string;
	/** Tooltip on the meta text, e.g. the absolute reset time. */
	metaTitle?: string;
	/** Accessible name of the bar itself (window and account), since the visible label sits beside it. */
	ariaLabel?: string;
}

export function barColor(percent: number): string {
	if (percent >= 90) return "var(--dsw-alias-state-error-primary, #d92d20)";
	if (percent >= 75) return "var(--dsw-alias-state-warn-primary, #e06c00)";
	// Prefer info fill over brand-primary: dark theme inverts brand-primary to near-white.
	return "var(--dsw-alias-button-info-fill, var(--dsw-static-deepseek-500, #4f6ef7))";
}

export function ProgressBar({ value, label, meta, metaTitle, ariaLabel }: ProgressBarProps) {
	const clamped = Math.max(0, Math.min(100, value));
	return (
		<div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
			{label === undefined ? null : (
				<div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
					<span style={{ ...hintStyle, color: "var(--dsw-alias-label-primary)" }}>{label}</span>
					{meta === undefined ? null : (
						<span style={hintStyle} title={metaTitle}>
							{meta}
						</span>
					)}
				</div>
			)}
			<div
				role="progressbar"
				aria-label={ariaLabel ?? label}
				aria-valuenow={clamped}
				aria-valuemin={0}
				aria-valuemax={100}
				style={{
					height: 6,
					borderRadius: 999,
					background: "var(--dsw-alias-border-l2)",
					overflow: "hidden",
				}}
			>
				<div
					style={{
						width: `${String(clamped)}%`,
						height: "100%",
						borderRadius: 999,
						background: barColor(clamped),
						transition: "width 0.3s ease, background 0.3s ease",
					}}
				/>
			</div>
		</div>
	);
}
