import * as assert from 'assert';

// You can import and use all API from the 'vscode' module
// as well as import your extension to test it
import * as vscode from 'vscode';
// import * as myExtension from '../../extension';

suite('Extension Test Suite', () => {
	vscode.window.showInformationMessage('Start all tests.');

	test('Sample test', () => {
		assert.strictEqual(-1, [1, 2, 3].indexOf(5));
		assert.strictEqual(-1, [1, 2, 3].indexOf(0));
	});

	suite('Macro Detection Tests', () => {
		test('Should detect correct macro name from toggle.test pattern', async () => {
			const content = '{%- import "./test.njk" as toggle -%}\n\n{{ toggle.test';
			const doc = await vscode.workspace.openTextDocument({
				content,
				language: 'njk'
			});

			// Test that at position after 'toggle.test', we detect 'test' as macro name
			const position = new vscode.Position(2, 14); // After 'toggle.test'

			// This would need access to extractCallContext which is not exported
			// For now, we can test the overall behavior by checking if completion/hover works
		});

		test('Should show correct macro description in hover', async () => {
			// Would need actual macro file and hover provider access
		});
	});

	suite('Parameter Detection Tests', () => {
		test('Should detect parameter name when cursor is on it', () => {
			// Test getParameterAtPosition logic
		});

		test('Should not detect macro name as parameter', () => {
			// Test that 'test' in 'toggle.test()' is not detected as parameter
		});
	});
});
