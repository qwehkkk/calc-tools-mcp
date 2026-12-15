# calc-tools-mcp

[![Calc Tools MCP server](https://mcprush.com/badge/calc-tools-mcp/card.svg)](https://mcprush.com/to/calc-tools-mcp?ref=badge)

**12 industry calculators as local, deterministic MCP tools.**

Companion MCP server to [calc.getoolkit.com](https://calc.getoolkit.com). It exposes the exact same calculators the website runs — same `verticals/*.json` definitions, same pure-JS formula and nesting engine — so an AI agent can call them directly instead of scraping a web page. Zero network calls at runtime, no API keys, fully reproducible.

> This is a sibling of [`getoolkit-mcp`](https://github.com/qwehkkk/getoolkit-mcp). That server holds deterministic **developer** utilities (hash/timestamp/UUID/base64/URL); this one holds **industry/quote** calculators. Two separate products, one publisher identity (`qwehkkk`).

## Install

```bash
npm install -g calc-tools-mcp
```

Or run without installing:

```bash
npx -y calc-tools-mcp
```

## Configure your MCP client

```json
{
  "mcpServers": {
    "calc-tools": {
      "command": "node",
      "args": ["/absolute/path/to/calc-tools-mcp/src/index.js"]
    }
  }
}
```

Transport: **stdio**. Node >= 18.

## Tools (12 calculators + 1 discovery tool)

Call `list_calculators` to enumerate all tools at runtime. Every input is optional and defaults to the website value.

| Tool | Calculator | Category |
|---|---|---|
| `calc_carton_blank_yield` | Carton blank & sheet yield (FEFCO 0201) | Packaging |
| `calc_pallet_carton_fit` | Pallet / carton fit and stacking | Logistics |
| `calc_acrylic_panel_quote` | Acrylic panel cutting & quote | Sheet cutting |
| `calc_glass_sheet_yield` | Glass sheet yield & quote | Sheet cutting |
| `calc_container_load_fit` | Container load plan (6 orientations) | Logistics |
| `calc_tile_quantity_calc` | Tile quantity & wastage | Construction |
| `calc_concrete_slab_mix` | Concrete volume, mix & cost | Construction |
| `calc_paint_wall_coverage` | Paint coverage & cans | Construction |
| `calc_sheet_metal_nesting` | Sheet metal nesting & quote | Sheet cutting |
| `calc_air_chargeable_weight` | Air freight chargeable weight | Logistics |
| `calc_cable_voltage_drop` | Cable voltage drop & sizing | Electrical |
| `calc_asphalt_tonnage` | Asphalt tonnage & area | Construction |
| `list_calculators` | Enumerate all calculators | Discovery |

## Example

```json
{ "name": "calc_carton_blank_yield", "arguments": { "L": 320, "W": 220, "H": 180 } }
```

Returns `structuredContent.results` (`perSheet`, `boardCost`, `util`, `sheetsNeeded`, `diePerBox`), a `layout` block (`perSheet`, `sheetsUsed`, `efficiency`) for nesting tools, plus a human-readable `content[0].text` with derived values and cost breakdown.

Boolean flags (e.g. `weightLimit`) are normalized to `1`/`0` in `structuredContent` so every value is numeric and schema-valid; the readable text shows `yes`/`no`.

## How it stays in sync with the website

The three engine files (`engine/formula.js`, `engine/nesting.js`, `engine/engine.js`) and all 12 `verticals/*.json` are copied verbatim from the `calc-tools` product factory. The MCP `compute()` function mirrors the website's `template/page.html` `compute()` step-for-step:

1. normalize inputs (select defaults are `parseFloat`-ed, matching the browser)
2. evaluate `formulas` in order into scope
3. resolve parts & sheet dimensions
4. run `Nest.solve()` for nesting tools
5. evaluate `outputs` cumulatively into `out`

When a calculator's JSON changes upstream, re-copy the engine + verticals and re-run `npm test` — the 169 assertions and 16 protocol assertions will catch any divergence.

## Tests

```bash
npm test          # 12 calculators, 169 assertions
node tests/e2e.mjs # MCP protocol: 13 tools, 16 assertions
```
