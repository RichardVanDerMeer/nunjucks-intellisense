# Change Log

All notable changes to the "Nunjucks Macro IntelliSense" extension will be documented in this file.

## [Unreleased]

### Added
- **Nested macro support** - Full support for macros called within other macro parameters
- Comprehensive unit test suite with test fixtures
- Development workflow documentation

### Fixed
- Parameter validation now correctly extracts only top-level parameters, ignoring nested macro parameters
- IntelliSense now correctly identifies which macro call the cursor is inside when working with nested macros
- Completion suggestions now show the correct macro's parameters based on cursor position in nested calls

## [1.0.0] - 2026-01-22

### Added
- Macro name auto-completion when typing `alias.` after imports
- Parameter completion with type, description, and default values
- Hover documentation showing full macro details with parameter table
- Hover on individual parameters to see specific parameter documentation
- Go to Definition (F12) support for jumping to macro source
- Real-time validation for unknown/invalid parameters
- Unused import detection with grayed-out styling
- Automatic workspace indexing of all `.njk` files
- File watcher for real-time index updates
- Support for JSDoc-style `{# @param ... #}` documentation
- Support for relative imports and node_modules package imports
- Manual refresh command: "Nunjucks: Refresh Macro Index"
- Problems panel integration for diagnostics
- Auto-trigger parameter completion after selecting macro name

### Features
- Smart completion that filters already-used parameters and matches current input
- Validation showing errors for unknown parameters with available parameter suggestions
- Documentation parsing from JSDoc-style comments including descriptions and parameter details
- Navigation to macro definitions in local files or node_modules
- Import resolution for both relative paths (./file.njk) and package imports (@package/file.njk)
