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
const diagnosticCollection = vscode.languages.createDiagnosticCollection('njk-macros');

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
				validateDocument(doc);
			}
		})
	);

	// Validate open documents when changed
	context.subscriptions.push(
		vscode.workspace.onDidChangeTextDocument(event => {
			if (event.document.fileName.endsWith('.njk')) {
				validateDocument(event.document);
			}
		})
	);

	// Validate all open documents on startup
	vscode.workspace.textDocuments.forEach(doc => {
		if (doc.fileName.endsWith('.njk')) {
			validateDocument(doc);
		}
	});

	// Clear diagnostics when document is closed
	context.subscriptions.push(
		vscode.workspace.onDidCloseTextDocument(doc => {
			diagnosticCollection.delete(doc.uri);
		})
	);

	context.subscriptions.push(diagnosticCollection);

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

	context.subscriptions.push(vscode.languages.registerDefinitionProvider(selector, new MacroDefinitionProvider()));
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

		return macros.map((macro: MacroDoc) => {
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
			.filter((p: MacroParam) => !used.has(p.name))
			.filter((p: MacroParam) => !currentWord || p.name.toLowerCase().includes(currentWord.toLowerCase()))
			.map((param: MacroParam) => {
				const item = new vscode.CompletionItem(param.name, vscode.CompletionItemKind.Property);

				// Build detail line with type and description
				const detailParts: string[] = [];
				if (param.type) {
					detailParts.push(param.type);
				}
				if (param.description) {
					detailParts.push(param.description);
				}
				item.detail = detailParts.length > 0 ? detailParts.join(' - ') : 'parameter';

				// Add label with description for inline display
				if (param.description) {
					item.label = {
						label: param.name,
						description: param.description
					};
				}

				// Build documentation markdown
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
		const macro = macros?.find((m: MacroDoc) => m.name === call.macroName);
		if (!macro) {
			return;
		}

		// Check if cursor is on a specific parameter name
		const paramName = getParameterAtPosition(document, position);
		if (paramName) {
			const param = macro.params.find((p: MacroParam) => p.name === paramName);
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

class MacroDefinitionProvider implements vscode.DefinitionProvider {
	async provideDefinition(
		document: vscode.TextDocument,
		position: vscode.Position
	): Promise<vscode.Location | undefined> {
		const call = extractCallContext(document, position);
		if (!call) {
			return;
		}

		const imports = parseImports(document);
		const targetImport = imports.find(i => i.alias === call.alias);
		if (!targetImport) {
			return;
		}

		// Resolve the import to get the file URI
		const resolvedUri = await resolveImport(targetImport.importPath, document.uri);
		if (!resolvedUri) {
			return;
		}

		// Read the file and find the macro definition
		try {
			const data = await vscode.workspace.fs.readFile(resolvedUri);
			const text = data.toString();

			// Find the macro definition position
			const macroRegex = new RegExp(`{%\\s*macro\\s+${call.macroName}\\s*\\(`, 'g');
			const match = macroRegex.exec(text);

			if (!match) {
				return;
			}

			// Convert offset to Position
			const lines = text.substring(0, match.index).split('\n');
			const line = lines.length - 1;
			const character = lines[lines.length - 1].length;
			const pos = new vscode.Position(line, character);

			return new vscode.Location(resolvedUri, pos);
		} catch (error) {
			console.warn(`Failed to read file ${resolvedUri.fsPath}:`, error);
			return undefined;
		}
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

	// Get the full word range at cursor to handle hover in the middle of a word
	const wordRange = document.getWordRangeAtPosition(position);
	let searchText = text.slice(0, cursorOffset);

	// If cursor is in the middle of a word, extend search text to include full word
	if (wordRange) {
		const wordEndOffset = document.offsetAt(wordRange.end);
		if (wordEndOffset > cursorOffset) {
			searchText = text.slice(0, wordEndOffset);
		}
	}

	// Look for all alias.macroName( patterns before cursor
	const callMatches = Array.from(searchText.matchAll(/(\w+)\.(\w+)\s*\(/g));
	
	// Also look for alias.macroName without parenthesis (for hover before typing '(')
	const nameMatches = Array.from(searchText.matchAll(/(\w+)\.(\w+)/g));

	// Filter out file paths (those with quotes or slashes before them)
	const filterFilePaths = (match: RegExpExecArray) => {
		const index = match.index!;
		const charBefore = index > 0 ? searchText[index - 1] : ' ';
		const afterPattern = searchText.slice(index + match[0].length, index + match[0].length + 1);

		// Exclude if preceded by quote or slash (file path)
		if (charBefore === '"' || charBefore === "'" || charBefore === '/') {
			return false;
		}
		// Exclude if followed by another dot (like test.njk.backup)
		if (afterPattern === '.') {
			return false;
		}
		return true;
	};

	const validCallMatches = callMatches.filter(filterFilePaths);
	const validNameMatches = nameMatches.filter(filterFilePaths);

	// First priority: Check if cursor is directly on a macro name (for hover)
	// This ensures hovering over nested macros shows the correct one, not the parent
	if (validNameMatches.length > 0) {
		const lastMatch = validNameMatches[validNameMatches.length - 1];
		const macroNameStart = lastMatch.index! + lastMatch[1].length + 1; // After "alias."
		const macroNameEnd = macroNameStart + lastMatch[2].length;
		
		// Check if cursor is on this specific macro name
		if (cursorOffset >= lastMatch.index! && cursorOffset <= macroNameEnd) {
			const alias = lastMatch[1];
			const macroName = lastMatch[2];
			
			// If this macro has a call with parameters, extract them
			const correspondingCall = validCallMatches.find(
				call => call.index === lastMatch.index && call[1] === alias && call[2] === macroName
			);
			
			if (correspondingCall) {
				const matchEnd = correspondingCall.index! + correspondingCall[0].length;
				const openParenOffset = matchEnd - 1;
				const insideParens = searchText.slice(openParenOffset + 1);
				const topLevelParams = extractTopLevelParams(insideParens);
				const usedParams = topLevelParams.map(p => p.name);
				return { alias, macroName, usedParams };
			}
			
			return { alias, macroName, usedParams: [] };
		}
	}

	// Second priority: Find which macro call's parameters we're inside
	// This is for completion/hover when cursor is in the parameter list
	if (validCallMatches.length > 0) {
		// Find the innermost open macro call by tracking parentheses depth
		let bestMatch: RegExpExecArray | undefined;
		let bestOpenParenOffset = -1;

		for (const match of validCallMatches) {
			const matchEnd = match.index! + match[0].length; // Points to char after '('
			const openParenOffset = matchEnd - 1; // Position of the '('
			
			// Only consider this call if cursor is after the opening paren
			if (cursorOffset <= openParenOffset) {
				continue;
			}

			// Find the matching closing paren for this macro call
			const closingParenOffset = findClosingParen(searchText, openParenOffset);

			// Check if cursor is inside this macro call's parameters
			if (closingParenOffset === -1 || cursorOffset <= closingParenOffset) {
				// Cursor is inside this call (or call is not closed yet)
				// Keep track of the innermost (latest) one
				if (openParenOffset > bestOpenParenOffset) {
					bestMatch = match;
					bestOpenParenOffset = openParenOffset;
				}
			}
		}

		if (bestMatch) {
			const alias = bestMatch[1];
			const macroName = bestMatch[2];

			// Extract used parameters from the opening paren of the best match to cursor
			const insideParens = searchText.slice(bestOpenParenOffset + 1);

			// Parse top-level parameters only (not from nested calls)
			const topLevelParams = extractTopLevelParams(insideParens);
			const usedParams = topLevelParams.map(p => p.name);

			return { alias, macroName, usedParams };
		}
	}

	return undefined;
}

/**
 * Finds the offset of the closing parenthesis that matches the opening one at startOffset.
 * Returns -1 if no matching closing paren is found.
 */
function findClosingParen(text: string, openParenOffset: number): number {
	let depth = 0;

	for (let i = openParenOffset; i < text.length; i++) {
		const char = text[i];

		if (char === '(') {
			depth++;
		} else if (char === ')') {
			depth--;
			if (depth === 0) {
				return i;
			}
		}
	}

	return -1; // No matching closing paren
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

		// For node_modules imports, resolve from the workspace folder
		const workspaceFolder = vscode.workspace.getWorkspaceFolder(from);
		if (!workspaceFolder) {
			console.warn(`No workspace folder found for ${from.fsPath}`);
			return undefined;
		}

		// Create a require function relative to the workspace
		const workspaceRequire = createRequire(path.join(workspaceFolder.uri.fsPath, 'package.json'));
		const resolved = workspaceRequire.resolve(importPath);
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

	// Find all comment blocks
	const commentMatches = Array.from(leading.matchAll(/{#-?([\s\S]*?)-?#}/g));
	if (commentMatches.length === 0) {
		return { params: [] };
	}

	// Get the last comment block (closest to the macro)
	const lastComment = commentMatches[commentMatches.length - 1];
	const commentStart = lastComment.index!;
	const commentEnd = commentStart + lastComment[0].length;

	// Check if there's any macro/endmacro between this comment and our macro
	const betweenCommentAndMacro = leading.slice(commentEnd, macroStart);
	const hasMacroTagsBetween = /{%\s*(macro|endmacro)/.test(betweenCommentAndMacro);

	// If there are macro tags between the comment and our macro, this comment is not for our macro
	if (hasMacroTagsBetween) {
		return { params: [] };
	}

	return parseDocblock(lastComment[1]);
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

/**
 * Finds all matching parentheses pairs in text starting at an offset.
 * Returns the content between the matching parentheses (excluding the parentheses themselves).
 */
function findMatchingParentheses(text: string, startOffset: number): string | undefined {
	let depth = 0;
	let startContent = -1;

	for (let i = startOffset; i < text.length; i++) {
		const char = text[i];

		if (char === '(') {
			depth++;
			if (depth === 1) {
				startContent = i + 1; // Start after the opening paren
			}
		} else if (char === ')') {
			depth--;
			if (depth === 0) {
				return text.slice(startContent, i);
			}
			if (depth < 0) {
				return undefined; // Unmatched closing paren
			}
		}
	}

	return undefined; // No matching closing paren found
}

/**
 * Extracts top-level parameter names from a parameter string, ignoring nested macro calls.
 * Returns an array of {name, offset} where offset is relative to the start of paramsText.
 */
function extractTopLevelParams(paramsText: string): Array<{ name: string; offset: number }> {
	const params: Array<{ name: string; offset: number }> = [];
	let depth = 0;
	let i = 0;

	while (i < paramsText.length) {
		const char = paramsText[i];

		if (char === '(') {
			depth++;
		} else if (char === ')') {
			depth--;
		} else if (depth === 0) {
			// Only look for parameters at depth 0 (top level)
			const remaining = paramsText.slice(i);
			const match = remaining.match(/^(\w+)\s*=/);
			if (match) {
				params.push({
					name: match[1],
					offset: i
				});
				// Skip past the parameter name
				i += match[0].length - 1; // -1 because we'll increment at the end
			}
		}

		i++;
	}

	return params;
}

async function validateDocument(document: vscode.TextDocument) {
	const diagnostics: vscode.Diagnostic[] = [];
	const text = document.getText();
	const imports = parseImports(document);

	// Track which aliases are used
	const usedAliases = new Set<string>();

	// Find all macro calls in the document - now with support for nested calls
	const callPattern = /(\w+)\.(\w+)\s*\(/g;
	let match: RegExpExecArray | null;

	while ((match = callPattern.exec(text))) {
		const alias = match[1];
		const macroName = match[2];
		const callStart = match.index;
		const openParenOffset = callStart + match[0].length - 1; // Position of '('

		// Check if this looks like a file path
		const charBefore = callStart > 0 ? text[callStart - 1] : ' ';
		if (charBefore === '"' || charBefore === "'" || charBefore === '/') {
			continue;
		}

		// Find the import for this alias
		const targetImport = imports.find(i => i.alias === alias);
		if (!targetImport) {
			continue;
		}

		// Mark this alias as used
		usedAliases.add(alias);

		// Load the macro definition
		const macros = await loadMacrosForImport(targetImport.importPath, document.uri);
		const macro = macros?.find((m: MacroDoc) => m.name === macroName);
		if (!macro) {
			// Macro doesn't exist in the imported file
			const macroNameStart = callStart + alias.length + 1; // After "alias."
			const startPos = document.positionAt(macroNameStart);
			const endPos = document.positionAt(macroNameStart + macroName.length);
			const range = new vscode.Range(startPos, endPos);

			const availableMacros = macros?.map((m: MacroDoc) => m.name).join(', ') || 'none';
			const diagnostic = new vscode.Diagnostic(
				range,
				`Macro '${macroName}' does not exist in '${targetImport.importPath}'. Available macros: ${availableMacros}`,
				vscode.DiagnosticSeverity.Error
			);
			diagnostic.source = 'njk-intellisense';
			diagnostics.push(diagnostic);
			continue;
		}

		// Get the parameters text, respecting nested parentheses
		const paramsText = findMatchingParentheses(text, openParenOffset);
		if (!paramsText) {
			continue; // Malformed call
		}

		// Parse the parameters in the call - only top-level parameters for this macro
		const validParamNames = new Set(macro.params.map(p => p.name));

		// Extract only top-level parameters (not from nested calls)
		const topLevelParams = extractTopLevelParams(paramsText);

		for (const param of topLevelParams) {
			if (!validParamNames.has(param.name)) {
				// Calculate the position of this parameter
				const paramOffset = openParenOffset + 1 + param.offset;
				const startPos = document.positionAt(paramOffset);
				const endPos = document.positionAt(paramOffset + param.name.length);
				const range = new vscode.Range(startPos, endPos);

				const diagnostic = new vscode.Diagnostic(
					range,
					`Unknown parameter '${param.name}' for macro '${macroName}'. Available parameters: ${Array.from(validParamNames).join(', ')}`,
					vscode.DiagnosticSeverity.Error
				);
				diagnostic.source = 'njk-intellisense';
				diagnostics.push(diagnostic);
			}
		}
	}

	// Check for unused imports
	for (const imp of imports) {
		if (!usedAliases.has(imp.alias)) {
			// Find the position of the entire import statement
			const importPattern = new RegExp(`{%-?\\s*import\\s+["'][^"']+["']\\s+as\\s+${imp.alias}\\s*(?:with\\s+context)?\\s*-?%}`, 'g');
			const importMatch = importPattern.exec(text);

			if (importMatch) {
				// Mark the entire import statement as unnecessary
				const startPos = document.positionAt(importMatch.index);
				const endPos = document.positionAt(importMatch.index + importMatch[0].length);
				const range = new vscode.Range(startPos, endPos);

				const diagnostic = new vscode.Diagnostic(
					range,
					`'${imp.alias}' is declared but its value is never read.`,
					vscode.DiagnosticSeverity.Information
				);
				diagnostic.source = 'njk-intellisense';
				diagnostic.tags = [vscode.DiagnosticTag.Unnecessary];
				diagnostics.push(diagnostic);
			}
		}
	}

	diagnosticCollection.set(document.uri, diagnostics);
}
