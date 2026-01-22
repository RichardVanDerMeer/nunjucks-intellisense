# Nunjucks Macro IntelliSense

Completions and hovers for Nunjucks macro calls in `.njk` files. The extension indexes macro definitions (including JSDoc-style `{# @param ... #}` comments) across your workspace and from imported macro files, then offers parameter suggestions when you type `alias.macro(...)`.

## Features

- Completion items for macro parameters when calling `alias.macro(...)`
- Hover tooltips that show macro description and a table of parameters
- Watches `.njk` files for changes and offers a `Nunjucks: Refresh Macro Index` command

## How to Document Macros

Add a Nunjucks comment block immediately above a macro definition:

```
{#
@param items {Array} Lijst met sitemap items
@param title {String} Titel van de sitemap
#}
{% macro renderSitemap(items, title = "Sitemap") %}
...
{% endmacro %}
```

The `@param` signature supports `@param name`, `@param name type`, or `@param name {type} description` formats. The comment text outside `@param` lines becomes the macro description.

## Commands

- `Nunjucks: Refresh Macro Index` (`njk-intellisense.refreshIndex`)

## Activation

Activates on `.njk` files (language `njk` or `nunjucks`) or when the refresh command runs.

## Development

```bash
pnpm install
pnpm run watch   # build in watch mode
pnpm run test    # run extension tests
```

Launch the "Extension" launch config to debug in VS Code.
