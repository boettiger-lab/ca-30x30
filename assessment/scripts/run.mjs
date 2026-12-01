#!/usr/bin/env node
/**
 * Run one theme query for one area and print the rows — for checking a
 * template while writing it. Uses the app's glen-charts engine and MCP client
 * (fetched from jsDelivr at the pinned tag) and its {{LAND}} token.
 *
 *   node scripts/run.mjs <theme> <query>                 # statewide
 *   node scripts/run.mjs <theme> <query> <jur> <id>      # e.g. ecoregion Mono
 *   node scripts/run.mjs <theme> <query> --sql           # print the expanded SQL only
 *   node scripts/run.mjs <theme> <query> --manager=federal   # one manager's conserved land
 *
 * GLEN_DIR=<glen-charts checkout> uses a local copy of the library instead.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tokens } from '../app/tokens.js';

const GLEN = 'v0.23.0';      // keep in step with index.html

async function glenEngine() {
    if (process.env.GLEN_DIR) return import(pathToFileURL(join(resolve(process.env.GLEN_DIR), 'core', 'engine.js')).href);
    // engine.js and the library files it imports, followed through their
    // relative imports, as the browser loads them.
    const root = join(tmpdir(), `glen-charts-${GLEN}`);
    const seen = new Set();
    const get = async rel => {
        if (seen.has(rel)) return;
        seen.add(rel);
        const res = await fetch(`https://cdn.jsdelivr.net/gh/SchmidtDSE/glen-charts@${GLEN}/${rel}`);
        if (!res.ok) throw new Error(`glen-charts ${GLEN} ${rel}: ${res.status}`);
        const text = await res.text();
        await mkdir(dirname(join(root, rel)), { recursive: true });
        await writeFile(join(root, rel), text);
        for (const [, spec] of text.matchAll(/^import[^'"]*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
            await get(join(dirname(rel), spec));
        }
    };
    await get('core/engine.js');
    const dir = join(root, 'core');
    return import(pathToFileURL(join(dir, 'engine.js')).href);
}

const { loadConfig, Engine, statewideAoi, jurisdictionAoi } = await glenEngine();
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const sqlOnly = args.includes('--sql');
const params = Object.fromEntries(args.filter(a => a.startsWith('--') && a.includes('=')).map(a => a.slice(2).split('=')));
const [themeId, query, jurId, ...idParts] = args.filter(a => !a.startsWith('--'));
const config = await loadConfig(root, p => readFile(p, 'utf8'), { themes: ['overview', themeId] });
const engine = new Engine(config, { mcpUrl: process.env.MCP_URL || config.app.mcp_url, dataBase: null, tokens });
const theme = config.themeById[themeId];
if (!theme) throw new Error(`No theme ${themeId}`);
const aoi = jurId
    ? jurisdictionAoi(config.app.jurisdictions.find(j => j.id === jurId), { id: idParts.join(' '), name: idParts.join(' ') }, config.app, params)
    : statewideAoi(config.app, params);
const sql = engine.sqlFor(theme, query, aoi);
if (sqlOnly) { console.log(sql); process.exit(0); }
const t0 = Date.now();
const rows = await engine.client.query(sql);
console.table(rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? +v.toPrecision(5) : v]))));
console.log(`${rows.length} rows, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
