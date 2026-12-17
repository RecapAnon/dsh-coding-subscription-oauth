/** Quota of one stored account, drawn on its row in a provider card's account list. */

import { hintStyle } from "../styles.ts";
import type { UsageView } from "../types.ts";
import {
	resetText,
	type Translate,
	usageNotes,
	usageWindowLabel,
	usageWindowRows,
	usedPercentText,
} from "../usage-display.ts";
import { ProgressBar } from "./ProgressBar.tsx";

export interface AccountQuotaProps {
	t: Translate;
	/** Name of the account, used in each bar's accessible label. */
	account: string;
	usage: UsageView | undefined;
	/** Why this account's quota could not be read. */
	error: string | undefined;
	loading: boolean;
	/** Clock for the relative reset times; injectable for tests. */
	now?: number;
}

const errorTextStyle = { ...hintStyle, color: "var(--dsw-alias-state-error-primary)" };

export function AccountQuota({ t, account, usage, error, loading, now }: AccountQuotaProps) {
	if (usage === undefined) {
		if (error !== undefined) return <p style={errorTextStyle}>{error}</p>;
		return loading ? <p style={hintStyle}>{t("usageLoading")}</p> : null;
	}
	const rows = usageWindowRows(usage);
	const individualUsed =
		usage.individualRemainingPercent === undefined ? undefined : Math.round(100 - usage.individualRemainingPercent);
	const individualReset = resetText(usage.individualResetsAt, t, now);
	const notes = usageNotes(usage, t);
	const empty = rows.length === 0 && individualUsed === undefined && notes.length === 0;
	return (
		<div data-account-quota style={{ display: "flex", flexDirection: "column", gap: 8 }}>
			{rows.map((row) => {
				const window = usageWindowLabel(row, t);
				const reset = resetText(row.resetsAt, t, now);
				const used = usedPercentText(row, t);
				return (
					<ProgressBar
						key={row.key}
						value={row.usedPercent}
						label={window}
						meta={reset === undefined ? used : `${used} · ${reset.text}`}
						{...(reset === undefined ? {} : { metaTitle: reset.title })}
						ariaLabel={t("usageProgressLabel", { account, window, value: row.usedPercent })}
					/>
				);
			})}
			{individualUsed === undefined ? null : (
				<ProgressBar
					value={individualUsed}
					label={t("usageIndividualLimit")}
					meta={
						individualReset === undefined
							? t("usagePercentUsed", { value: individualUsed })
							: `${t("usagePercentUsed", { value: individualUsed })} · ${individualReset.text}`
					}
					{...(individualReset === undefined ? {} : { metaTitle: individualReset.title })}
					ariaLabel={t("usageProgressLabel", {
						account,
						window: t("usageIndividualLimit"),
						value: individualUsed,
					})}
				/>
			)}
			{notes.map((note) => (
				<p key={note} style={hintStyle}>
					{note}
				</p>
			))}
			{empty ? <p style={hintStyle}>{t("usageEmpty")}</p> : null}
			{error === undefined ? null : <p style={errorTextStyle}>{error}</p>}
		</div>
	);
}
