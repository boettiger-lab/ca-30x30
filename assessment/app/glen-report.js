/**
 * glen-report.js — What the 30x30 Biodiversity Assessment adds to glen v5's
 * report in the main app (SchmidtDSE/glen#572): the {{LAND}} token, whose
 * manager filter needs code, the representation table (the report's Tables
 * 3–13) and the "How to read this" note. layers-input.json lists it as a
 * plugin.
 *
 * The table and the manager rules are the Assessment Explorer's own modules
 * beside this file (represent.js, tokens.js), so /assessment/ and the main
 * app's Report tab show the same tables. Only the glue is here: in a
 * glen-charts extension they were handed { engine, aoi, params }, and here
 * they are handed glen's subject, settings and run().
 *
 * Options (from the plugin entry in layers-input.json):
 *   land, land_manager   the {{LAND}} templates, as in assessment/config/app.json
 *   report_url           the published report, for the note's link
 */

// the Assessment Explorer's modules, beside this file
const CA = new URL('./', import.meta.url).href;
const GC = 'https://cdn.jsdelivr.net/gh/SchmidtDSE/glen-charts@v0.23.1/core/';

const shortName = s => String(s).replace(/^(Congressional|State Senate|Assembly) District /, (m, k) => ({ Congressional: 'CD ', 'State Senate': 'SD ', Assembly: 'AD ' }[k]));

/** What a sub-state area is called in "on par with the ... level". */
const KIND_WORD = { ecoregion: 'ecoregion', county: 'county', cd: 'district', sldu: 'district', sldl: 'district' };

export default {
    name: 'ca-30x30',
    async setup(ctx, options = {}) {
        const [tokens, represent, gcFormat] = await Promise.all([
            import(`${CA}tokens.js`),
            import(`${CA}represent.js`),
            import(`${GC}format.js`),
        ]);
        const { unitFilter, agencyPick } = tokens;
        const { renderRepresentation, NEED, REP_CSS } = represent;
        // the table formats with glen-charts' own module, as in the app
        gcFormat.setFormatOptions({ pct_decimals: 1 });
        const app = (params) => ({ params });

        // {{LAND}}: the subject's land cells with the conserved shares, of
        // the chosen managers only when one is chosen ({{CELLS}} is glen's).
        ctx.reportToken('LAND', ({ params, settings }) => {
            const units = unitFilter(app(params), settings);
            return units ? options.land_manager.replaceAll('{{UNITS}}', units) : options.land;
        });

        /** The chosen manager ({ value, label, levels, agencies? }), or null for all. */
        const managerOf = (params, settings) => {
            const p = params.find(x => x.id === 'manager');
            const o = p?.options.find(x => x.value === (settings.manager ?? p.default));
            if (!o?.levels) return null;
            const a = agencyPick(app(params), settings);
            if (!a) return o;
            const label = a.picked.length === 1 ? a.picked[0].label : `${a.picked.length} ${o.label.toLowerCase()} managers`;
            return { value: a.picked.map(x => x.value).join(','), label, levels: o.levels, agencies: a.picked.flatMap(x => x.agencies) };
        };
        const ownShare = r => {
            const a = Number(r?.gap12_acres), b = Number(r?.gap34_acres);
            return a + b > 0 ? a / (a + b) : null;
        };

        ctx.cardType('representation', {
            async load({ card, run, subject, references, settings }) {
                const params = ctx.params?.params || [];
                const isRegion = subject.kind === 'region';
                const mgr = managerOf(params, settings);
                const [rows, st, ar, state] = await Promise.all([
                    run(card.query),
                    run('overview/protection', { subject: 'region' }),
                    isRegion ? null : run('overview/protection'),
                    isRegion || mgr ? null : run(card.query, { subject: 'region' }).catch(() => null),
                ]);
                const report = references.find(r => r.id === 'report');
                return [rows, {
                    stateLevel: st?.[0]?.frac_gap12 ?? null,
                    areaLevel: ar?.[0]?.frac_gap12 ?? null,
                    areaLabel: shortName(subject.name),
                    areaKind: KIND_WORD[subject.kind] || 'area',
                    report: isRegion ? report?.values?.features ?? null : null,
                    manager: mgr,
                    managerLevel: mgr ? ownShare((isRegion ? st : ar)?.[0]) : null,
                    state,
                }];
            },
            render(el, card, [rows, c]) {
                renderRepresentation(el, card, rows, c);
            },
            describe(card, [rows]) {
                return (rows || []).filter(r => r.frac_gap12 != null)
                    .map(r => ({ label: `${card.title}: ${r.label}`, value: r.frac_gap12 }));
            },
            css: REP_CSS + FRAMEWORK_CSS,
        });

        // "How to read this": the report's framework, or what a manager's
        // tables show; the levels are filled in once they load.
        ctx.cardType('framework', {
            async load({ run, subject, settings }) {
                const isRegion = subject.kind === 'region';
                const [st, ar] = await Promise.all([
                    run('overview/protection', { subject: 'region' }),
                    isRegion ? null : run('overview/protection'),
                ]);
                return { isRegion, subject, mgr: managerOf(ctx.params?.params || [], settings), state: st?.[0]?.frac_gap12 ?? null, area: ar?.[0]?.frac_gap12 ?? null };
            },
            render(el, card, d, { format, escapeHtml }) {
                el.innerHTML = d.mgr ? managerNote(d.mgr, d.isRegion, escapeHtml)
                    : frameworkNote(d, { format, escapeHtml, NEED, reportUrl: options.report_url || '#' });
            },
        });
    },
};

function frameworkNote({ isRegion, subject, state, area }, { format, escapeHtml, NEED, reportUrl }) {
    const place = escapeHtml(shortName(subject.name || 'this area'));
    const lvl = isRegion
        ? `<span class="ca-level">${state != null ? format(state, 'pct') : 'California’s level'}</span>`
        : `<span class="area-level">${area != null ? format(area, 'pct') : `${place}’s level`}</span>`;
    const whose = isRegion ? 'California' : place;
    return `<details class="framework">
        <summary><b>How to read this</b> — the report's representation framework</summary>
        <div class="framework-body">
        <p>Each table shows how much of a habitat or feature lies in <b>30x30 Conservation Areas</b> (GAP 1–2), on
           <b>other conserved or public land</b> (GAP 3–4), and on <b>non-conserved land</b>, following the
           <a href="${escapeHtml(reportUrl)}" target="_blank" rel="noopener">2025 Biodiversity Assessment</a>.</p>
        <ul class="need-legend">
            <li><span class="pct need-under">&lt; 20%</span> ${NEED.under.label}${isRegion ? '' : ` (or below ${lvl}, where that is under 20%)`}</li>
            <li><span class="pct need-slight">20% – ${lvl}</span> ${NEED.slightly_under.label}</li>
            <li><span class="pct need-par">≥ ${lvl}</span> ${NEED.on_par.label}: ${whose}’s current share of land in 30x30</li>
            <li><span class="pct need-na key">Key feature</span> rare or critical; the report recommends conserving all remaining extent</li>
        </ul>
        <p>The <b>pathway</b> pie splits what lies outside 30x30: <span class="sw s34"></span> other conserved or public land
           (improve management or durability) vs <span class="sw snone"></span> non-conserved land (acquisition or easement).
           ${isRegion ? 'Need classes compare with California’s level.'
        : `Need classes compare with ${place}’s own share of land in 30x30 (the dashed tick on each bar), not California’s (the solid tick);
           the <b>California</b> column gives each feature’s statewide share in 30x30, coloured against California’s level, so the statewide goal stays in view.`}
           ${isRegion ? 'The <b>Report</b> column gives the published value and this app’s difference from it, in percentage points.' : ''}</p>
        <p class="tile-note">No AI model is involved in these numbers: each is fixed, reviewable SQL over public data, in the saved report.</p>
        </div></details>`;
}

function who(mgr, escapeHtml) {
    const m = escapeHtml(mgr.label);
    if (mgr.agencies) return mgr.agencies.length === 1 && mgr.agencies[0] === mgr.label
        ? `the managing agency <b>${m}</b> in the 2025 Conserved Areas inventory`
        : `the managing ${mgr.agencies.length > 1 ? 'agencies' : 'agency'} ${escapeHtml(mgr.agencies.join('; '))} in the 2025 Conserved Areas inventory (<b>${m}</b>)`;
    const names = mgr.levels;
    return `a <b>${m}</b> manager${names.length > 1 || names[0] !== mgr.label
        ? ` (manager level ${escapeHtml(names.join(', '))} in the 2025 Conserved Areas inventory)` : ''}`;
}

function managerNote(mgr, isRegion, escapeHtml) {
    const m = escapeHtml(mgr.label);
    return `<details class="framework" open>
        <summary><b>How to read this</b>: ${m} land only</summary>
        <div class="framework-body">
        <p>Only conserved land with ${who(mgr, escapeHtml)} counts here.</p>
        <p>In each table, a bar is ${m} land only: of what ${m} holds of a habitat or feature in this ${isRegion ? 'state' : 'area'},
           the share in <span class="sw s12"></span> 30x30 (GAP 1–2) and in <span class="sw s34"></span> GAP 3–4.
           The dashed tick is the share of all ${m} land here in 30x30, so a feature left of it is less protected than ${m}’s land as a whole.
           <b>GAP 3–4</b> gives the acres that could be managed to count toward 30x30, and the last column what ${m} holds of each feature
           and its share of the feature’s whole extent here.</p>
        <p>Need classes and the report’s published values describe all managers together, so they are not shown here.
           Choose <b>All</b> under “Managed by” to see them.</p>
        <p class="tile-note">The manager is each unit’s managing agency level (CPAD / CCED); for an easement it is the easement holder,
           so non-profit land includes easements on private land.</p>
        </div></details>`;
}

const FRAMEWORK_CSS = `
.report-card--representation .report-card-body { overflow-x: auto; }
.framework { font-size: 12.5px; color: var(--text-2); }
.framework summary { cursor: pointer; color: var(--text); }
.framework-body p { margin: 8px 0; }
.need-legend { list-style: none; padding: 0; margin: 8px 0; display: grid; gap: 5px; }
.need-legend .pct { min-width: 92px; font-size: 11.5px; margin-right: 6px; }
`;
