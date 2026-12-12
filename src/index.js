#!/usr/bin/env node
/**
 * calc-tools-mcp — 12 industry calculators exposed as local MCP tools.
 *
 * 与 https://calc.getoolkit.com 共用同一份 verticals/*.json 定义与纯 JS 公式引擎。
 * 每个计算器注册为一个 tool，参数从 JSON 的 inputs 自动生成 zod schema，
 * 默认值取自 JSON，输出与网页 compute() 完全一致。
 *
 * Transport: stdio. Node >= 18. Zero network calls at runtime.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { compute, configs, label } from './compute.js';

const CUR = { CNY: '¥', USD: '$', EUR: '€', GBP: '£' };

const server = new McpServer({
  name: 'calc-tools-mcp',
  version: '0.1.0'
});

function toolName(slug) {
  return 'calc_' + slug.replace(/-/g, '_');
}

function fmt(n, d) {
  if (typeof n === 'boolean') return n ? 'yes' : 'no';   // boolean 标志（如 weightLimit）
  if (typeof n !== 'number' || !isFinite(n)) return '—';
  const digits = d == null ? 2 : d;
  return Math.abs(n) >= 1000
    ? n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : n.toFixed(digits);
}

/** 从 JSON inputs 动态构造 zod 参数对象 */
function inputShape(config) {
  const shape = {};
  for (const f of (config.inputs || [])) {
    let s;
    const numericFalse = f.numeric === false;
    if (f.type === 'select' && numericFalse) {
      s = z.string();
    } else {
      s = z.number();
      if (f.min != null) s = s.min(f.min);
      if (f.max != null) s = s.max(f.max);
    }
    let desc = label(f.label) + (f.unit ? ' (' + f.unit + ')' : '');
    if (f.hint) desc += ' — ' + label(f.hint);
    if (f.type === 'select' && f.options) {
      desc += ' Options: ' + f.options.map(o => `${o.value}=${label(o.label)}`).join(', ');
    }
    s = s.describe(desc);
    const raw = f.default;
    const normalized = (f.type === 'select' && !numericFalse && raw != null && !isNaN(parseFloat(raw)))
      ? parseFloat(raw) : raw;
    if (normalized != null && normalized !== '') {
      s = s.default(normalized);
    } else {
      s = s.optional();
    }
    shape[f.id] = s;
  }
  return shape;
}

/** 把 structuredContent 渲染成适合 agent 引用的可读文本 */
function formatText(config, R) {
  const cur = CUR[config.currency || 'USD'] || '';
  const lines = [];
  lines.push(`## ${label(config.name)}`);
  if (config.tagline) lines.push(label(config.tagline));
  lines.push('');

  lines.push('### Results');
  const kpiIds = new Set((config.kpis || []).map(k => k.id));
  for (const k of (config.kpis || [])) {
    const v = R.out[k.id];
    if (v == null) continue;
    let s = fmt(v, k.digits);
    if (k.money || k.hl === true && config.currency) {
      // money flag 优先；hl 仅表示高亮，不自动加货币符号
    }
    if (k.money) s = cur + s;
    if (k.suffix) s += k.suffix;
    else if (k.unit) s += ' ' + k.unit;
    lines.push(`- ${label(k.label)}: ${s}`);
  }
  const extra = Object.keys(R.out).filter(id => !kpiIds.has(id));
  if (extra.length) {
    lines.push('');
    lines.push('### Additional outputs');
    for (const id of extra) lines.push(`- ${id}: ${fmt(R.out[id], 4)}`);
  }
  if (config.sheets && config.sheets.length && R.layout.sheetsUsed > 0) {
    lines.push('');
    lines.push('### Nesting / yield');
    lines.push(`- Pieces per sheet: ${R.layout.perSheet}`);
    lines.push(`- Sheets used: ${R.layout.sheetsUsed}`);
    lines.push(`- Utilization: ${fmt(R.layout.efficiency * 100, 1)}%`);
  }
  if (R.breakdown.length) {
    lines.push('');
    lines.push('### Cost breakdown');
    for (const b of R.breakdown) lines.push(`- ${b.label}: ${cur}${fmt(b.value, 2)}`);
  }
  const derivedKeys = Object.keys(R.derived).filter(k => !k.endsWith('_err') && !kpiIds.has(k));
  if (derivedKeys.length) {
    lines.push('');
    lines.push('### Intermediate values');
    lines.push(derivedKeys.map(k => `${k}=${fmt(R.derived[k], 3)}`).join(', '));
  }
  lines.push('');
  lines.push('Source: https://calc.getoolkit.com/' + config.slug + '/');
  return lines.join('\n');
}

const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false
};

/* ---------------- 12 个计算器，逐个动态注册 ---------------- */
for (const config of configs) {
  const outputsShape = {};
  for (const k of (config.kpis || [])) outputsShape[k.id] = z.number();
  for (const o of (config.outputs || [])) outputsShape[o.id] = z.number();

  server.registerTool(
    toolName(config.slug),
    {
      title: label(config.name),
      description:
        label(config.name) + ' — ' + label(config.tagline) + '. ' +
        'Deterministic local calculation using the same formulas as calc.getoolkit.com. ' +
        'All inputs are optional and default to the website values.',
      annotations,
      inputSchema: inputShape(config),
      outputSchema: {
        calculator: z.string(),
        note: z.string(),
        results: z.object(outputsShape),
        layout: z.object({
          perSheet: z.number(),
          sheetsUsed: z.number(),
          efficiency: z.number()
        }),
        currency: z.string()
      }
    },
    async (args) => {
      const R = compute(config, args);
      const results = {};
      for (const [k, v] of Object.entries(R.out)) {
        // boolean 标志（如 weightLimit）归一为 1/0，保证符合 number schema；
        // 网页端原本就把 true/false 当 1/0 显示。NaN/Infinity 归零。
        if (typeof v === 'boolean') results[k] = v ? 1 : 0;
        else results[k] = typeof v === 'number' && isFinite(v) ? v : 0;
      }
      return {
        content: [{ type: 'text', text: formatText(config, R) }],
        structuredContent: {
          calculator: config.slug,
          note: label(config.tagline),
          results,
          layout: R.layout,
          currency: config.currency || 'USD'
        }
      };
    }
  );
}

/* ---------------- 发现工具：列出全部计算器 ---------------- */
server.registerTool(
  'list_calculators',
  {
    title: 'List calculators',
    description: 'List all 12 industry calculators available in this MCP server, with their tool names, categories and one-line descriptions.',
    annotations,
    inputSchema: {},
    outputSchema: {
      count: z.number(),
      calculators: z.array(z.object({
        tool: z.string(),
        slug: z.string(),
        category: z.string(),
        name: z.string(),
        description: z.string()
      }))
    }
  },
  async () => {
    const list = configs.map(c => ({
      tool: toolName(c.slug),
      slug: c.slug,
      category: label(c.category),
      name: label(c.name),
      description: label(c.tagline)
    }));
    return {
      content: [{ type: 'text', text: list.map(c => `- ${c.tool} [${c.category}]: ${c.name} — ${c.description}`).join('\n') }],
      structuredContent: { count: list.length, calculators: list }
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(err => {
  console.error('calc-tools-mcp failed to start:', err);
  process.exit(1);
});
