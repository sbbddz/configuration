/**
 * Clean mode: one summary line per collapsed tool call, inside the normal tool box.
 * Expanded rows keep the tool's original renderers. Hidden thinking runs render nothing at all.
 */

import { homedir } from "node:os";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { formatReadLineRange } from "@earendil-works/pi-coding-agent";
import { Box, type Component, Container, Text, TruncatedText } from "@earendil-works/pi-tui";

const HOME = homedir();

export default function cleanMode(pi: ExtensionAPI): void {
	pi.on("session_start", (_event, ctx) => ctx.ui.setHiddenThinkingLabel(""));

	pi.registerToolRenderer((toolName, next) => {
		const original = next();
		const shell = original?.renderShell;

		return {
			renderShell: shell,
			renderCall(args, theme, context) {
				if (!context.expanded) return cleanCall(toolName, args, theme, context, shell);
				return (
					original?.renderCall?.(args, theme, { ...context, lastComponent: undefined }) ??
					fallbackCall(toolName, args, theme)
				);
			},
			renderResult(result, options, theme, context) {
				if (!options.expanded) return new Container();
				return (
					original?.renderResult?.(result, options, theme, { ...context, lastComponent: undefined }) ??
					fallbackResult(result, theme, context.isError)
				);
			},
		};
	});
}

function cleanCall(
	toolName: string,
	args: unknown,
	theme: Theme,
	context: { isPartial: boolean; isError: boolean; outputPad: number },
	shell: "default" | "self" | undefined,
): Component {
	const line = summary(toolName, args, theme);
	if (shell !== "self") return new TruncatedText(line, 0, 0);

	const bg = context.isPartial ? "toolPendingBg" : context.isError ? "toolErrorBg" : "toolSuccessBg";
	const box = new Box(context.outputPad, 1, (text: string) => theme.bg(bg, text));
	box.addChild(new TruncatedText(line, 0, 0));
	return box;
}

function summary(toolName: string, args: unknown, theme: Theme): string {
	const { text, path } = excerpt(toolName, args);
	const title = theme.fg("toolTitle", theme.bold(toolName));
	return text ? `${title} ${theme.fg(path ? "accent" : "muted", text)}` : title;
}

function excerpt(toolName: string, args: unknown): { text: string; path?: boolean } {
	const a: Record<string, unknown> = isRecord(args) ? args : {};
	switch (toolName) {
		case "bash":
		case "powershell":
			return { text: firstLine(a.command) };
		case "read": {
			const path = filePath(a);
			return { text: `${shorten(path)}${formatReadLineRange(a.offset, a.limit)}`, path: true };
		}
		case "write":
		case "edit":
			return { text: shorten(filePath(a)), path: true };
		case "ls":
			return { text: shorten(filePath(a) || "."), path: true };
		case "find":
		case "grep": {
			const pattern = flat(a.pattern);
			const dir = flat(a.path);
			return { text: [pattern, dir && `in ${shorten(dir)}`].filter(Boolean).join(" ") };
		}
		case "codemode":
			return { text: firstCodeLine(a.code) };
		default: {
			const first = Object.values(a).find((value) => typeof value === "string" && value.trim());
			return { text: firstLine(first) };
		}
	}
}

function fallbackCall(toolName: string, args: unknown, theme: Theme): Component {
	const title = theme.fg("toolTitle", theme.bold(toolName));
	const body = args == null ? "" : JSON.stringify(args, null, 2);
	return new Text(body && body !== "{}" ? `${title}\n\n${body}` : title, 0, 0);
}

function fallbackResult(
	result: { content: Array<{ type: string; text?: string }> },
	theme: Theme,
	isError: boolean,
): Component {
	const output = result.content
		.filter((c) => c.type === "text" && c.text)
		.map((c) => c.text ?? "")
		.join("\n")
		.trim();
	return output ? new Text(theme.fg(isError ? "error" : "toolOutput", output), 0, 0) : new Container();
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function filePath(args: Record<string, unknown>): string {
	return flat(args.path) || flat(args.file_path);
}

function flat(value: unknown): string {
	return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function firstLine(value: unknown): string {
	if (typeof value !== "string") return "";
	return flat(value.split("\n").find((line) => line.trim()) ?? "");
}

function firstCodeLine(value: unknown): string {
	if (typeof value !== "string") return "";
	for (const line of value.split("\n")) {
		const trimmed = line.trim();
		if (trimmed && !trimmed.startsWith("// @options:")) return flat(trimmed);
	}
	return "";
}

function shorten(path: string): string {
	if (path === HOME) return "~";
	return path.startsWith(`${HOME}/`) ? `~${path.slice(HOME.length)}` : path;
}
