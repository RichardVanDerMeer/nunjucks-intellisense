import * as assert from 'assert';
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';

suite('Nunjucks Macro Extension Test Suite', () => {
	vscode.window.showInformationMessage('Running Nunjucks Macro IntelliSense tests...');

	const fixturesPath = path.join(__dirname, '..', '..', 'src', 'test', 'fixtures');
	const testWorkspacePath = path.join(__dirname, '..', '..', 'src', 'test', 'workspace');

	// Ensure test workspace directory exists
	suiteSetup(async function () {
		this.timeout(15000);

		// Create workspace directory if it doesn't exist
		if (!fs.existsSync(testWorkspacePath)) {
			fs.mkdirSync(testWorkspacePath, { recursive: true });
		}

		// Wait for extension to activate by getting the extension
		const extension = vscode.extensions.getExtension('richardvandermeer.njk-intellisense');
		if (extension) {
			if (!extension.isActive) {
				await extension.activate();
			}
		}

		// Give the extension time to activate
		await new Promise(resolve => setTimeout(resolve, 1000));

		// Refresh the macro index to pick up fixture files
		await vscode.commands.executeCommand('njk-intellisense.refreshIndex');

		// Wait for indexing to complete - longer timeout for file system operations
		await new Promise(resolve => setTimeout(resolve, 2000));
	});

	// Cleanup after tests
	suiteTeardown(function () {
		// Clean up test workspace files
		if (fs.existsSync(testWorkspacePath)) {
			const files = fs.readdirSync(testWorkspacePath);
			files.forEach(file => {
				const filePath = path.join(testWorkspacePath, file);
				if (fs.statSync(filePath).isFile()) {
					fs.unlinkSync(filePath);
				}
			});
		}
	});

	suite('Nested Macro Calls', () => {
		test('Should handle nested macro calls without validation errors', async function () {
			this.timeout(8000);

			const testFile = path.join(testWorkspacePath, 'nested-valid.njk');
			const buttonPath = path.join(fixturesPath, 'button.njk');
			const bandPath = path.join(fixturesPath, 'band.njk');
			const mediaPath = path.join(fixturesPath, 'media.njk');

			const content = `{%- import "${bandPath}" as band -%}
{%- import "${mediaPath}" as media -%}

{{ band.band(
	classes = "band--spacing",
	content = media.image(
		imageSrc = "/assets/images/test.jpg",
		caption = "Test caption",
		width = "1280",
		height = "960",
		lightbox = false,
		alt = "Test image"
	)
) }}`;

			fs.writeFileSync(testFile, content);

			const doc = await vscode.workspace.openTextDocument(testFile);
			await vscode.window.showTextDocument(doc);

			// Trigger validation by saving
			await doc.save();

			// Wait for validation to complete
			await new Promise(resolve => setTimeout(resolve, 2000));

			const diagnostics = vscode.languages.getDiagnostics(doc.uri);
			const errors = diagnostics.filter(d => d.severity === vscode.DiagnosticSeverity.Error);
			assert.strictEqual(errors.length, 0, `Should have no errors, but got: ${errors.map(e => e.message).join(', ')}`);
		});

		test('Should validate parameters in nested macro calls', async function () {
			this.timeout(8000);

			const testFile = path.join(testWorkspacePath, 'nested-invalid.njk');
			const bandPath = path.join(fixturesPath, 'band.njk');
			const mediaPath = path.join(fixturesPath, 'media.njk');

			const content = `{%- import "${bandPath}" as band -%}
{%- import "${mediaPath}" as media -%}

{{ band.band(
	classes = "band--spacing",
	content = media.image(
		imageSrc = "/assets/images/test.jpg",
		invalidNestedParam = "test"
	)
) }}`;

			fs.writeFileSync(testFile, content);

			const doc = await vscode.workspace.openTextDocument(testFile);
			const editor = await vscode.window.showTextDocument(doc);

			// Trigger validation by saving the document
			await doc.save();

			// Wait for validation to complete
			await new Promise(resolve => setTimeout(resolve, 2000));

			const diagnostics = vscode.languages.getDiagnostics(doc.uri);
			const invalidParamError = diagnostics.find(d => d.message.includes('invalidNestedParam'));
			assert.ok(invalidParamError, `Should report error for invalid parameter in nested call. Got diagnostics: ${diagnostics.map(d => d.message).join(', ')}`);
			assert.strictEqual(invalidParamError.severity, vscode.DiagnosticSeverity.Error);
		});

		test('Should handle deeply nested macro calls', async function () {
			this.timeout(8000);

			const testFile = path.join(testWorkspacePath, 'deeply-nested.njk');
			const bandPath = path.join(fixturesPath, 'band.njk');
			const mediaPath = path.join(fixturesPath, 'media.njk');
			const buttonPath = path.join(fixturesPath, 'button.njk');

			const content = `{%- import "${bandPath}" as band -%}
{%- import "${mediaPath}" as media -%}
{%- import "${buttonPath}" as btn -%}

{{ band.band(
	classes = "wrapper",
	content = band.band(
		classes = "inner",
		content = media.image(
			imageSrc = "/test.jpg",
			caption = btn.button(
				text = "Click",
				variant = "secondary"
			),
			alt = "Test"
		)
	)
) }}`;

			fs.writeFileSync(testFile, content);

			const doc = await vscode.workspace.openTextDocument(testFile);
			await vscode.window.showTextDocument(doc);

			// Trigger validation by saving
			await doc.save();

			// Wait for validation to complete
			await new Promise(resolve => setTimeout(resolve, 2000));

			const diagnostics = vscode.languages.getDiagnostics(doc.uri);
			const errors = diagnostics.filter(d => d.severity === vscode.DiagnosticSeverity.Error);
			assert.strictEqual(errors.length, 0, `Should handle deeply nested calls without errors. Got: ${errors.map(e => e.message).join(', ')}`);
		});
	});

	suite('Parameter Validation', () => {
		test('Should show error for invalid parameter', async function () {
			this.timeout(8000);

			const testFile = path.join(testWorkspacePath, 'invalid-param.njk');
			const buttonPath = path.join(fixturesPath, 'button.njk');

			const content = `{%- import "${buttonPath}" as btn -%}

{{ btn.button(invalidParam = "test") }}`;

			fs.writeFileSync(testFile, content);

			const doc = await vscode.workspace.openTextDocument(testFile);
			const editor = await vscode.window.showTextDocument(doc);

			// Trigger validation by saving the document
			await doc.save();

			// Wait for validation to complete
			await new Promise(resolve => setTimeout(resolve, 2000));

			const diagnostics = vscode.languages.getDiagnostics(doc.uri);
			assert.ok(diagnostics.length > 0, `Should have diagnostics, got ${diagnostics.length}`);
			const invalidParamError = diagnostics.find(d => d.message.includes('invalidParam'));
			assert.ok(invalidParamError, `Should report error for invalid parameter. Diagnostics: ${diagnostics.map(d => d.message).join(', ')}`);
			assert.strictEqual(invalidParamError.severity, vscode.DiagnosticSeverity.Error);
		});

		test('Should validate all parameters in a call', async function () {
			this.timeout(8000);

			const testFile = path.join(testWorkspacePath, 'multiple-invalid.njk');
			const buttonPath = path.join(fixturesPath, 'button.njk');

			const content = `{%- import "${buttonPath}" as btn -%}

{{ btn.button(
	text = "Click",
	invalid1 = "test1",
	variant = "primary",
	invalid2 = "test2"
) }}`;

			fs.writeFileSync(testFile, content);

			const doc = await vscode.workspace.openTextDocument(testFile);
			const editor = await vscode.window.showTextDocument(doc);

			// Trigger validation by saving the document
			await doc.save();

			// Wait for validation to complete
			await new Promise(resolve => setTimeout(resolve, 2000));

			const diagnostics = vscode.languages.getDiagnostics(doc.uri);
			const errors = diagnostics.filter(d =>
				d.severity === vscode.DiagnosticSeverity.Error &&
				(d.message.includes('invalid1') || d.message.includes('invalid2'))
			);
			assert.strictEqual(errors.length, 2, `Should find both invalid parameters. Got: ${diagnostics.map(d => d.message).join(', ')}`);
		});
	});

	suite('Import Management', () => {
		test('Should mark unused imports as unnecessary', async function () {
			this.timeout(8000);

			const testFile = path.join(testWorkspacePath, 'unused-import.njk');
			const buttonPath = path.join(fixturesPath, 'button.njk');
			const mediaPath = path.join(fixturesPath, 'media.njk');

			const content = `{%- import "${buttonPath}" as btn -%}
{%- import "${mediaPath}" as media -%}

{{ btn.button(text = "Click") }}`;

			fs.writeFileSync(testFile, content);

			const doc = await vscode.workspace.openTextDocument(testFile);
			const editor = await vscode.window.showTextDocument(doc);

			// Trigger validation by saving the document
			await doc.save();

			// Wait for validation to complete
			await new Promise(resolve => setTimeout(resolve, 2000));

			const diagnostics = vscode.languages.getDiagnostics(doc.uri);
			const unusedImport = diagnostics.find(d =>
				d.message.includes('media') && d.message.includes('never read')
			);
			assert.ok(unusedImport, `Should report unused import. Got diagnostics: ${diagnostics.map(d => d.message).join(', ')}`);
			assert.strictEqual(unusedImport.severity, vscode.DiagnosticSeverity.Information);
			assert.ok(unusedImport.tags?.includes(vscode.DiagnosticTag.Unnecessary), 'Should be tagged as unnecessary');
		});

		test('Should not mark used imports as unused', async function () {
			this.timeout(8000);

			const testFile = path.join(testWorkspacePath, 'used-import.njk');
			const buttonPath = path.join(fixturesPath, 'button.njk');

			const content = `{%- import "${buttonPath}" as btn -%}

{{ btn.button(text = "Click") }}`;

			fs.writeFileSync(testFile, content);

			const doc = await vscode.workspace.openTextDocument(testFile);
			await vscode.window.showTextDocument(doc);

			// Trigger validation by saving
			await doc.save();

			// Wait for validation to complete
			await new Promise(resolve => setTimeout(resolve, 2000));

			const diagnostics = vscode.languages.getDiagnostics(doc.uri);
			const unusedImport = diagnostics.find(d =>
				d.message.includes('btn') && d.message.includes('never read')
			);
			assert.ok(!unusedImport, `Should not report used import as unused. Got diagnostics: ${diagnostics.map(d => d.message).join(', ')}`);
		});
	});

	suite('Edge Cases', () => {
		test('Should handle macros with no parameters', async function () {
			this.timeout(8000);

			const testFile = path.join(testWorkspacePath, 'no-params.njk');
			const buttonPath = path.join(fixturesPath, 'button.njk');

			const content = `{%- import "${buttonPath}" as btn -%}

{{ btn.button() }}`;

			fs.writeFileSync(testFile, content);

			const doc = await vscode.workspace.openTextDocument(testFile);
			await vscode.window.showTextDocument(doc);

			// Trigger validation by saving
			await doc.save();

			// Wait for validation to complete
			await new Promise(resolve => setTimeout(resolve, 2000));

			const diagnostics = vscode.languages.getDiagnostics(doc.uri);
			const errors = diagnostics.filter(d => d.severity === vscode.DiagnosticSeverity.Error);
			assert.strictEqual(errors.length, 0, `Should handle calls with no parameters. Got: ${errors.map(e => e.message).join(', ')}`);
		});

		test('Should handle macro calls with only default parameters', async function () {
			this.timeout(8000);

			const testFile = path.join(testWorkspacePath, 'defaults-only.njk');
			const buttonPath = path.join(fixturesPath, 'button.njk');

			const content = `{%- import "${buttonPath}" as btn -%}

{{ btn.button(
	text = "Click",
	disabled = true
) }}`;

			fs.writeFileSync(testFile, content);

			const doc = await vscode.workspace.openTextDocument(testFile);
			await vscode.window.showTextDocument(doc);

			// Trigger validation by saving
			await doc.save();

			// Wait for validation to complete
			await new Promise(resolve => setTimeout(resolve, 2000));

			const diagnostics = vscode.languages.getDiagnostics(doc.uri);
			const errors = diagnostics.filter(d => d.severity === vscode.DiagnosticSeverity.Error);
			assert.strictEqual(errors.length, 0, `Should handle valid parameters. Got: ${errors.map(e => e.message).join(', ')}`);
		});
	});
});
