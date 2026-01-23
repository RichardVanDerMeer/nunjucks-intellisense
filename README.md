# Nunjucks Macro IntelliSense

Intelligent code completion, validation, and navigation for Nunjucks macros in `.njk` files. This extension provides a comprehensive development experience for Nunjucks templates with JSDoc-style documentation support.

## Features

### 🎯 Macro Name Completion

- Auto-complete macro names when typing `alias.` after an import
- Shows macro descriptions and parameter lists in completion items
- Automatically triggers parameter completion after selecting a macro

### 📝 Parameter Completion

- Smart parameter suggestions when calling macros: `alias.macro(...)`
- Displays parameter types, descriptions, and default values
- Filters out already-used parameters
- Shows only parameters matching what you're typing

### 📖 Hover Documentation

- Hover over macro names to see complete documentation with parameter table
- Hover over individual parameters to see specific parameter documentation
- Supports both local and imported macros

### 🔍 Go to Definition

- Jump to macro definitions with F12 or Ctrl+Click (Cmd+Click on Mac)
- Works for both relative imports and node_modules packages

### ✅ Validation & Diagnostics

- Error highlighting for unknown/invalid parameters
- **Nested macro support** - Validates parameters even in deeply nested macro calls
- Unused import detection (grayed out with info message)
- Real-time validation as you type
- Problems panel integration

### 🔄 Auto-Indexing

- Automatically indexes all `.njk` files in your workspace
- Watches for file changes and updates index in real-time
- Manual refresh command available

## Usage

### 1. Document Your Macros

Add JSDoc-style comments above macro definitions:

```nunjucks
{#
  Renders a sitemap navigation component

  @param items {Array} List of sitemap items to render
  @param title {String} Title for the sitemap section
  @param depth {Number} Maximum depth level to display
#}
{% macro renderSitemap(items, title = "Sitemap", depth = 3) %}
  <!-- macro implementation -->
{% endmacro %}
```

**Supported formats:**

- `@param name` - Basic parameter
- `@param name {type}` - Parameter with type
- `@param name {type} description` - Full documentation
- `@param name - description` - Parameter with description

### 2. Import Macros

Import macros using standard Nunjucks syntax:

```nunjucks
{% import "./macros/navigation.njk" as nav %}
{% import "@your-package/macros/utils.njk" as utils %}
```

### 3. Get IntelliSense

**Macro completion:**

```nunjucks
{{ nav. }}  <!-- Triggers macro name suggestions -->
```

**Parameter completion:**

```nunjucks
{{ nav.renderSitemap( }}  <!-- Triggers parameter suggestions -->
{{ nav.renderSitemap(items=pages, ) }}  <!-- Shows remaining parameters -->
```

**Hover documentation:**

- Hover over `renderSitemap` to see full macro documentation
- Hover over parameter names (like `items`) to see specific parameter info

**Go to definition:**

- Press F12 or Ctrl+Click (Cmd+Click on Mac) on macro name to jump to definition

### 4. Validation

The extension automatically validates:

- **Unknown parameters** - Red squiggle under invalid parameter names (including nested macro calls)
- **Unused imports** - Grayed out imports that aren't used

**Example with nested macros:**

```nunjucks
{% import "./macros/band.njk" as band %}
{% import "./macros/media.njk" as media %}

{{ band.band(
    classes = "band--spacing",
    content = media.image(
        imageSrc = "/assets/images/photo.jpg",
        caption = "Photo caption",
        width = "1280",
        height = "960",
        lightbox = false,
        alt = "Photo description"
    )
) }}
```

The extension validates parameters in both the outer `band.band()` call and the nested `media.image()` call.

Errors appear in the editor and the Problems panel.

## Commands

- **Nunjucks: Refresh Macro Index** (`njk-intellisense.refreshIndex`) - Manually refresh the macro index

## Requirements

- VS Code 1.108.1 or higher
- Nunjucks template files with `.njk` extension

## Extension Settings

This extension works out of the box with no configuration required. It automatically:

- Detects `.njk` files in your workspace
- Indexes macro definitions on startup
- Watches for file changes

## Known Issues

None at this time. Please report issues on [GitHub](https://github.com/RichardVanDerMeer/nunjucks-intellisense/issues).

## Release Notes

### 1.0.0

Initial release with:

- Macro name completion
- Parameter completion with type and description
- Hover documentation
- Go to definition
- Parameter validation
- Unused import detection

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## Credits

This extension was built with the assistance of [GitHub Copilot](https://github.com/features/copilot).

## Development

```bash
pnpm install
pnpm run watch   # build in watch mode
pnpm run test    # run extension tests
```

Launch the "Run Extension" debug configuration in VS Code to test the extension.

## License

MIT
