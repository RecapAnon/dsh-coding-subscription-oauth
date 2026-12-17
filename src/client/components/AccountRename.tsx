import { useEffect, useId, useRef, useState } from "react";
import { compactButtonStyle, errorStyle, hintStyle, inputStyle, primaryButtonStyle } from "../styles.ts";

/**
 * Inline rename for one saved account. Only the operator label changes; an
 * empty name clears it and the row falls back to the account id.
 */
export function AccountRename({
	account,
	currentLabel,
	disabled,
	labels,
	onSave,
}: {
	readonly account: string;
	readonly currentLabel: string | undefined;
	readonly disabled: boolean;
	readonly labels: { action: string; input: string; hint: string; save: string; cancel: string };
	readonly onSave: (label: string) => Promise<string | undefined>;
}) {
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState("");
	const [error, setError] = useState<string>();
	const [pending, setPending] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const restoreFocus = useRef(false);
	const id = useId();
	const inputId = `${id}-input`;
	const hintId = `${id}-hint`;
	const errorId = `${id}-error`;

	useEffect(() => {
		if (open) {
			input.current?.focus();
			input.current?.select();
			return;
		}
		if (!restoreFocus.current) return;
		restoreFocus.current = false;
		trigger.current?.focus();
	}, [open]);

	const close = (): void => {
		restoreFocus.current = true;
		setOpen(false);
		setError(undefined);
	};

	const save = (): void => {
		if (pending || disabled) return;
		setPending(true);
		setError(undefined);
		void onSave(draft).then(
			(failure) => {
				setPending(false);
				if (failure === undefined) {
					close();
					return;
				}
				setError(failure);
				// Save was disabled while pending, which drops focus for keyboard users; return it to the field.
				input.current?.focus();
			},
			() => setPending(false),
		);
	};

	if (!open) {
		return (
			<button
				ref={trigger}
				type="button"
				style={compactButtonStyle}
				disabled={disabled}
				aria-label={`${labels.action} · ${account}`}
				onClick={() => {
					setDraft(currentLabel ?? "");
					setError(undefined);
					setOpen(true);
				}}
			>
				{labels.action}
			</button>
		);
	}

	return (
		<div style={{ display: "flex", flexDirection: "column", gap: 6, flex: "1 1 100%" }}>
			<div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
				<label htmlFor={inputId} style={hintStyle}>
					{labels.input}
				</label>
				<input
					ref={input}
					id={inputId}
					style={{ ...inputStyle, flex: "1 1 200px" }}
					value={draft}
					// readOnly instead of disabled keeps keyboard focus in the field while saving and after a failure.
					readOnly={pending}
					aria-busy={pending ? true : undefined}
					aria-invalid={error === undefined ? undefined : true}
					aria-describedby={error === undefined ? hintId : `${hintId} ${errorId}`}
					onChange={(event) => {
						setDraft(event.target.value);
					}}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							save();
						} else if (event.key === "Escape") {
							event.preventDefault();
							if (!pending) close();
						}
					}}
				/>
				<button type="button" style={primaryButtonStyle} disabled={pending || disabled} onClick={save}>
					{labels.save}
				</button>
				<button type="button" style={compactButtonStyle} disabled={pending} onClick={close}>
					{labels.cancel}
				</button>
			</div>
			<p id={hintId} style={{ ...hintStyle, margin: 0 }}>
				{labels.hint}
			</p>
			{error === undefined ? null : (
				<p id={errorId} role="alert" style={{ ...errorStyle, margin: 0 }}>
					{error}
				</p>
			)}
		</div>
	);
}
