import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const client = new Client({ name: 'calc-tools-e2e', version: '1.0.0' });
const transport = new StdioClientTransport({
  command: 'node',
  args: ['src/index.js'],
  cwd: ROOT
});

let pass = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); pass++; };

try {
  await client.connect(transport);

  const { tools } = await client.listTools();
  console.log(`Tools exposed: ${tools.length}`);
  ok(tools.length === 13, `expected 13 tools (12 calculators + list), got ${tools.length}`);

  const names = tools.map(t => t.name);
  ok(names.includes('list_calculators'), 'list_calculators registered');
  for (const slug of ['carton_blank_yield', 'concrete_slab_mix', 'container_load_fit', 'cable_voltage_drop']) {
    ok(names.includes('calc_' + slug), `calc_${slug} registered`);
  }

  // annotations 检查
  const ct = tools.find(t => t.name === 'calc_carton_blank_yield');
  ok(ct.annotations && ct.annotations.readOnlyHint === true, 'readOnlyHint annotation present');

  // 用默认值调用纸箱工具
  const r1 = await client.callTool({ name: 'calc_carton_blank_yield', arguments: {} });
  ok(r1.structuredContent && r1.structuredContent.calculator === 'carton-blank-yield', 'structuredContent returned');
  ok(typeof r1.structuredContent.results.perSheet === 'number', 'perSheet is number');
  ok(r1.structuredContent.results.perSheet === 5, `perSheet=5, got ${r1.structuredContent.results.perSheet}`);
  ok(Math.abs(r1.structuredContent.results.boardCost - 1.44) < 0.001, `boardCost=1.44, got ${r1.structuredContent.results.boardCost}`);
  ok(r1.content[0].text.includes('blankW=') && r1.content[0].text.includes('1,157'),
    'readable text contains derived blankW=1,157');
  console.log(`  carton_blank_yield perSheet=${r1.structuredContent.results.perSheet} boardCost=${r1.structuredContent.results.boardCost}`);

  // 带参数调用
  const r2 = await client.callTool({
    name: 'calc_carton_blank_yield',
    arguments: { L: 500, W: 400, H: 300 }
  });
  ok(r2.structuredContent.results.perSheet !== 5, 'custom input changes result');
  console.log(`  custom input perSheet=${r2.structuredContent.results.perSheet}`);

  // 布尔输出归一：container-load-fit 的 weightLimit 必须是 0/1 数字
  const r3 = await client.callTool({ name: 'calc_container_load_fit', arguments: {} });
  ok([0, 1].includes(r3.structuredContent.results.weightLimit),
    `weightLimit normalized to 0/1, got ${r3.structuredContent.results.weightLimit}`);
  console.log(`  container_load_fit weightLimit=${r3.structuredContent.results.weightLimit}`);

  // select 字符串默认值：concrete 的 mix 生效
  const r4 = await client.callTool({ name: 'calc_concrete_slab_mix', arguments: {} });
  ok(Object.values(r4.structuredContent.results).every(v => typeof v === 'number'),
    'concrete all outputs numeric');
  console.log(`  concrete_slab_mix outputs=${Object.keys(r4.structuredContent.results).length}`);

  // list 工具
  const r5 = await client.callTool({ name: 'list_calculators', arguments: {} });
  ok(r5.structuredContent.count === 12, `list count 12, got ${r5.structuredContent.count}`);

  console.log(`\n${pass} E2E assertions passed — MCP protocol OK`);
} finally {
  await client.close();
}
