// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import * as path from 'path';
import { createRequire } from 'module';
import * as vscode from 'vscode';

type MacroParam = {
	name: string;
	type?: string;
	description?: string;
	defaultValue?: string;
};

type MacroDoc = {
	name: string;
	description?: string;
	params: MacroParam[];
	uri: vscode.Uri;
};

type ImportAlias = {
	alias: string;
	importPath: string;
};

const macroCache = new Map<string, MacroDoc[]>();
const requireFromWorkspace = createRequire(path.join(process.cwd(), 'package.json'));

export async function activate(context: vscode.ExtensionContext) {
	await indexWorkspaceMacros();

	const watcher = vscode.workspace.createFileSystemWatcher('**/*.njk');
	watcher.onDidCreate(uri => refreshMacroFile(uri));
	watcher.onDidChange(uri => refreshMacroFile(uri));
	watcher.onDidDelete(uri => macroCache.delete(uri.fsPath));
	context.subscriptions.push(watcher);

	// Also refresh when documents are saved (for open editors)
	context.subscriptions.push(
		vscode.workspace.onDidSaveTextDocument(doc => {
			if (doc.fileName.endsWith('.njk')) {
				refreshMacroFile(doc.uri);
			}
		})
	);

	context.subscriptions.push(
		vscode.commands.registerCommand('njk-intellisense.refreshIndex', async () => {
			await indexWorkspaceMacros();
			vscode.window.showInformationMessage('Nunjucks macro index refreshed.');
		})
	);

	const selector: vscode.DocumentSelector = [
		{ pattern: '**/*.njk' },
		{ language: 'nunjucks' }
	];

	context.subscriptions.push(
		vscode.languages.registerCompletionItemProvider(
			selector,
			new MacroNameCompletionProvider(),
			'.'
		)
	);

	context.subscriptions.push(
		vscode.languages.registerCompletionItemProvider(
			selector,
			new ParameterNameCompletionProvider(),
			'(', ',', ' '
		)
	);

	context.subscriptions.push(vscode.languages.registerHoverProvider(selector, new MacroHoverProvider()));
}

export function deactivate() { }

class MacroNameCompletionProvider implements vscode.CompletionItemProvider {
	async provideCompletionItems(
		document: vscode.TextDocument,
		position: vscode.Position
	): Promise<vscode.CompletionItem[] | undefined> {
		const lineText = document.lineAt(position.line).text;
		const beforeCursor = lineText.substring(0, position.character);

		// Check if we just typed '<alias>.'
		const match = beforeCursor.match(/(\w+)\.\s*$/);
		if (!match) {
			return;
		}

		const alias = match[1];
		const imports = parseImports(document);
		const targetImport = imports.find(i => i.alias === alias);
		if (!targetImport) {
			return;
		}

		const macros = await loadMacrosForImport(targetImport.importPath, document.uri);
		if (!macros || macros.length === 0) {
			return;
		}

		return macros.map(macro => {
			const item = new vscode.CompletionItem(macro.name, vscode.CompletionItemKind.Function);
			item.detail = `macro ${macro.name}`;

			// Build documentation with description and parameter list
			const md = new vscode.MarkdownString();
			if (macro.description) {
				md.appendMarkdown(macro.description);
			}

			if (macro.params.length > 0) {
				md.appendMarkdown('\n\n**Parameters:**\n');
				for (const p of macro.params) {
					const type = p.type ? ` {${p.type}}` : '';
					const desc = p.description ? ` - ${p.description}` : '';
					const defaultVal = p.defaultValue ? ` (default: ${p.defaultValue})` : '';
					md.appendMarkdown(`\n- \`${p.name}\`${type}${desc}${defaultVal}`);
				}
			}

			item.documentation = md;
			item.insertText = new vscode.SnippetString(`${macro.name}(\$0)`);
			item.command = {
				command: 'editor.action.triggerSuggest',
				title: 'Trigger Parameter Suggestions'
			};
			return item;
		});
	}
}

class ParameterNameCompletionProvider implements vscode.CompletionItemProvider {
	async provideCompletionItems(
		document: vscode.TextDocument,
		position: vscode.Position
	): Promise<vscode.CompletionItem[] | undefined> {
		const call = extractCallContext(document, position);
		// Only provide completions if we're inside parentheses
		if (!call || call.usedParams.length === 0 && !isInsideParentheses(document, position)) {
			if (!call) {
				return;
			}
			// Check if we're actually inside the call parentheses
			const text = document.getText();
			const offset = document.offsetAt(position);
			const before = text.slice(0, offset);
			if (before.lastIndexOf('(') === -1 || before.lastIndexOf('(') < before.lastIndexOf(')')) {
				return;
			}
		}

		const imports = parseImports(document);
		const targetImport = imports.find(i => i.alias === call.alias);
		if (!targetImport) {
			return;
		}

		const macros = await loadMacrosForImport(targetImport.importPath, document.uri);
		const macro = macros?.find(m => m.name === call.macroName);
		if (!macro) {
			return;
		}

		// Get current word being typed
		const wordRange = document.getWordRangeAtPosition(position);
		const currentWord = wordRange ? document.getText(wordRange) : '';

		// Filter params that match what's being typed
		const used = new Set(call.usedParams);
		return macro.params
			.filter(p => !used.has(p.name))
			.filter(p => !currentWord || p.name.toLowerCase().includes(currentWord.toLowerCase()))
			.map(param => {
				const item = new vscode.CompletionItem(param.name, vscode.CompletionItemKind.Property);
				item.detail = param.type ?? 'parameter';

				const md = new vscode.MarkdownString();
				md.appendMarkdown(`**${param.name}**`);
				if (param.type) {
					md.appendMarkdown(` \`{${param.type}}\``);
				}
				if (param.description) {
					md.appendMarkdown(`\n\n${param.description}`);
				}
				if (param.defaultValue) {
					md.appendMarkdown(`\n\n*Default:* \`${param.defaultValue}\``);
				}
				item.documentation = md;

				item.insertText = new vscode.SnippetString(`${param.name} = \${1:${param.defaultValue ?? ''}}`);
				item.sortText = `0_${param.name}`; // Sort before other suggestions
				return item;
			});
	}
}

class MacroHoverProvider implements vscode.HoverProvider {
	async provideHover(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Hover | undefined> {
		const call = extractCallContext(document, position);
		if (!call) {
			return;
		}

		const imports = parseImports(document);
		const targetImport = imports.find(i => i.alias === call.alias);
		if (!targetImport) {
			return;
		}

		const macros = await loadMacrosForImport(targetImport.importPath, document.uri);
		const macro = macros?.find(m => m.name === call.macroName);
		if (!macro) {
			return;
		}

		// Check if cursor is on a specific parameter name
		const paramName = getParameterAtPosition(document, position);
		if (paramName) {
			const param = macro.params.find(p => p.name === paramName);
			if (param) {
				// Show only this parameter's documentation
				const md = new vscode.MarkdownString();
				md.appendMarkdown(`**${param.name}**`);
				if (param.type) {
					md.appendMarkdown(` \`{${param.type}}\``);
				}
				if (param.description) {
					md.appendMarkdown(`\n\n${param.description}`);
				}
				if (param.defaultValue) {
					md.appendMarkdown(`\n\n*Default:* \`${param.defaultValue}\``);
				}
				md.supportHtml = false;
				md.isTrusted = true;
				return new vscode.Hover(md);
			}
		}

		// Show full macro documentation
		const md = new vscode.MarkdownString();
		md.appendMarkdown(`**${macro.name}**`);
		if (macro.description) {
			md.appendMarkdown(`\n\n${macro.description}`);
		}
		if (macro.params.length > 0) {
			md.appendMarkdown('\n\n| Param | Type | Description | Default |');
			md.appendMarkdown('\n| --- | --- | --- | --- |');
			for (const p of macro.params) {
				md.appendMarkdown(
					`\n| ${p.name} | ${p.type ?? ''} | ${p.description ?? ''} | ${p.defaultValue ?? ''} |`
				);
			}
		}
		md.supportHtml = false;
		md.isTrusted = true;
		return new vscode.Hover(md);
	}
}

function parseImports(document: vscode.TextDocument): ImportAlias[] {
	const text = document.getText();
	const pattern = /{%-?\s*import\s+["']([^"']+)["']\s+as\s+(\w+)\s*(?:with\s+context)?\s*-?%}/g;
	const results: ImportAlias[] = [];
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		results.push({ alias: match[2], importPath: match[1] });
	}
	return results;
}

function getParameterAtPosition(document: vscode.TextDocument, position: vscode.Position): string | undefined {
	// Get the word at the cursor position
	const wordRange = document.getWordRangeAtPosition(position, /\w+/);
	if (!wordRange) {
		return;
	}

	const word = document.getText(wordRange);
	const text = document.getText();
	const offset = document.offsetAt(wordRange.start);
	const before = text.slice(0, offset);

	// Check if we're inside parentheses
	const lastOpen = before.lastIndexOf('(');
	const lastClose = before.lastIndexOf(')');
	if (lastOpen === -1 || lastOpen < lastClose) {
		return;
	}

	// Make sure we're not on the macro name itself (which comes before the '(')
	const betweenOpenAndWord = before.slice(lastOpen + 1);
	if (betweenOpenAndWord.trim() === '' && !text.slice(offset + word.length).trimStart().startsWith('=')) {
		// We might be right after the '(' but this could still be the macro name check
		// Only return if there's actually content suggesting this is a param
		return;
	}

	// Check if this word looks like a parameter name (before an '=' or preceded by ',' or whitespace after '(')
	const afterWord = text.slice(offset + word.length).trimStart();
	const beforeWordInCall = before.slice(lastOpen + 1).trimEnd();

	// Parameter if followed by '='
	if (afterWord.startsWith('=')) {
		return word;
	}

	// Or preceded by ',' (subsequent params)
	if (beforeWordInCall.endsWith(',')) {
		return word;
	}

	// Or it's the first param after '(' and followed by '='
	const sinceOpen = before.slice(lastOpen + 1).trim();
	if (sinceOpen.endsWith(word) && afterWord.startsWith('=')) {
		return word;
	}

	return;
}

function extractCallContext(
	document: vscode.TextDocument,
	position: vscode.Position
): { alias: string; macroName: string; usedParams: string[] } | undefined {
	const text = document.getText();
	const cursorOffset = document.offsetAt(position);
	const before = text.slice(0, cursorOffset);

	// Try to find macro call pattern (alias.macroName)
	const wordRange = document.getWordRangeAtPosition(position, /(\w+)\.(\w+)/);
	if (wordRange) {
		const match = document.getText(wordRange).match(/(\w+)\.(\w+)/);
		if (match) {
			return { alias: match[1], macroName: match[2], usedParams: [] };
		}
	}

	// Otherwise look for call with parentheses
	const openParen = before.lastIndexOf('(');
	if (openParen === -1) {
		return;
	}
	const callPrefix = before.slice(0, openParen);
	const callMatch = callPrefix.match(/(\w+)\.(\w+)\s*$/);
	if (!callMatch) {
		return;
	}
	const argsText = before.slice(openParen + 1);
	const usedParams = Array.from(argsText.matchAll(/(\w+)\s*=/g)).map(m => m[1]);
	return { alias: callMatch[1], macroName: callMatch[2], usedParams };
}

async function loadMacrosForImport(importPath: string, from: vscode.Uri): Promise<MacroDoc[] | undefined> {
	const resolvedUri = await resolveImport(importPath, from);
	if (!resolvedUri) {
		return;
	}
	const cached = macroCache.get(resolvedUri.fsPath);
	if (cached) {
		return cached;
	}
	return refreshMacroFile(resolvedUri);
}

async function resolveImport(importPath: string, from: vscode.Uri): Promise<vscode.Uri | undefined> {
	try {
		if (importPath.startsWith('.')) {
			let candidate = path.resolve(path.dirname(from.fsPath), importPath);
			if (!path.extname(candidate)) {
				candidate = `${candidate}.njk`;
			}
			return vscode.Uri.file(candidate);
		}
		const resolved = requireFromWorkspace.resolve(importPath);
		return vscode.Uri.file(resolved);
	} catch (error) {
		console.warn(`Could not resolve import ${importPath}:`, error);
		return undefined;
	}
}

async function indexWorkspaceMacros() {
	macroCache.clear();
	const files = await vscode.workspace.findFiles('**/*.njk');
	await Promise.all(files.map(uri => refreshMacroFile(uri)));
}

async function refreshMacroFile(uri: vscode.Uri): Promise<MacroDoc[] | undefined> {
	try {
		const data = await vscode.workspace.fs.readFile(uri);
		const text = data.toString();
		const macros = parseMacros(text, uri);
		macroCache.set(uri.fsPath, macros);
		return macros;
	} catch (error) {
		console.warn(`Failed to parse macros from ${uri.fsPath}:`, error);
		return undefined;
	}
}

function isInsideParentheses(document: vscode.TextDocument, position: vscode.Position): boolean {
	const text = document.getText();
	const offset = document.offsetAt(position);
	const before = text.slice(0, offset);
	const lastOpen = before.lastIndexOf('(');
	const lastClose = before.lastIndexOf(')');
	return lastOpen !== -1 && lastOpen > lastClose;
}

function parseMacros(text: string, uri: vscode.Uri): MacroDoc[] {
	const macroRegex = /{%\s*macro\s+(\w+)\s*\(([^)]*)\)\s*%}/g;
	const macros: MacroDoc[] = [];
	let match: RegExpExecArray | null;
	while ((match = macroRegex.exec(text))) {
		const name = match[1];
		const params = parseParams(match[2]);
		const doc = findDocblock(text, match.index);
		macros.push({
			name,
			description: doc.description,
			params: mergeParamDocs(params, doc.params),
			uri
		});
	}
	return macros;
}

function parseParams(raw: string): MacroParam[] {
	return raw
		.split(',')
		.map(s => s.trim())
		.filter(Boolean)
		.map(chunk => {
			const [namePart, ...defaultParts] = chunk.split('=').map(p => p.trim());
			return {
				name: namePart,
				defaultValue: defaultParts.length ? defaultParts.join('=') : undefined
			};
		});
}


function findDocblock(text: string, macroStart: number): { description?: string; params: MacroParam[] } {
	const leading = text.slice(0, macroStart);
	// Find the LAST comment block immediately before the macro (non-greedy, anchored to end)
	const docMatch = /{#-?([\s\S]*?)-?#}\s*$/.exec(leading);
	if (!docMatch) {
		return { params: [] };
	}

	const commentContent = docMatch[1];

	// Stop at macro definition or endmacro tags
	const cleanedContent = commentContent.split(/{%\s*(macro|endmacro)/)[0];

	return parseDocblock(cleanedContent);
}

function parseDocblock(raw: string): { description?: string; params: MacroParam[] } {
	const lines = raw
		.split(/\r?\n/)
		.map(l => l.replace(/^\s*[-*\s]?/, '').trim())
		.filter(Boolean);
	const params: MacroParam[] = [];
	const descriptionLines: string[] = [];
	for (const line of lines) {
		if (line.startsWith('@param')) {
			const paramLine = line.replace('@param', '').trim();
			const match = paramLine.match(/(?:{([^}]+)})?\s*(\w+)\s*-?\s*(.*)/);
			if (match) {
				params.push({ name: match[2], type: match[1], description: match[3] });
			}
			continue;
		}
		descriptionLines.push(line);
	}
	return { description: descriptionLines.join(' '), params };
}

function mergeParamDocs(parsed: MacroParam[], docParams: MacroParam[]): MacroParam[] {
	const docByName = new Map(docParams.map(p => [p.name, p] as const));
	return parsed.map(p => {
		const doc = docByName.get(p.name);
		return {
			...p,
			type: doc?.type ?? p.type,
			description: doc?.description ?? p.description,
			defaultValue: p.defaultValue
		};
	});
}
