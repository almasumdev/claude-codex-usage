// Builds the HTML of each picture. Sizes and colours follow VS Code 1.151, theme "Dark 2026".
import { CODICONS } from './codicons.mjs';
import { LOCALE, NORMAL, NOW, RED, YELLOW } from './sample.mjs';

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const icon = (name) => {
  if (!CODICONS[name]) throw new Error(`Add the icon "${name}" to codicons.mjs`);
  return `<svg class="ci" viewBox="0 0 300 300"><path transform="matrix(1 0 0 -1 0 300)" d="${CODICONS[name]}"/></svg>`;
};

/** Text with VS Code icon syntax, such as "$(sparkle) Claude 48%". */
const label = (text) => escape(text).replace(/\$\(([a-z-]+)\)/g, (_, name) => icon(name));

const CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; background: transparent; }
body { font: 13px/19px "Segoe WPC", "Segoe UI", -apple-system, BlinkMacSystemFont, system-ui, Ubuntu, sans-serif; color: #bfbfbf; overflow: hidden; }
.ci { width: 16px; height: 16px; fill: currentColor; flex: none; }
.canvas { width: 800px; background: #121314; border: 1px solid #2a2b2c; border-radius: 12px; overflow: hidden; position: relative; }

.bar { height: 26px; padding: 2px 12px; background: #191a1b; color: #8c8c8c; display: flex; justify-content: space-between; font-size: 12px; line-height: 22px; font-variant-numeric: tabular-nums; }
.bar > div { display: flex; }
.item { height: 22px; display: flex; align-items: center; white-space: pre; padding: 0 5px; margin: 0 3px; }
.item.warning, .item.error { color: #fff; margin: 0; padding: 0 8px; }
.item.warning { background: #7a6400; }
.item.error { background: #b00e0e; }
.item.hovered { background: #323233; color: #fff; }
.item.edge { margin: 0; }

.hover { width: max-content; background: #202122; border: 1px solid #2a2b2c; border-radius: 8px; padding: 4px 8px; box-shadow: 0 0 12px rgba(0, 0, 0, .14); }
.hover p { margin: 8px 0; }
.hover p:first-child { margin-top: 0; }
.hover p:last-child { margin-bottom: 0; }
.hover table { font: inherit; border-spacing: 2px; }
.hover th, .hover td { padding: 1px; white-space: nowrap; }
.hover tbody td { height: 22px; }
.hover code { font-family: Consolas, "SF Mono", Menlo, "Ubuntu Mono", monospace; background: #242526; border-radius: 3px; padding: 0 .4em; }
.hover a { color: #48a0c7; }

.pick { width: 600px; background: #202122; border: 1px solid #2a2b2c; border-radius: 8px; box-shadow: 0 0 20px rgba(0, 0, 0, .15); overflow: hidden; }
.pick .title { text-align: center; padding: 3px 0; height: 25px; }
.pick .head { padding: 6px 6px 4px; }
.pick .input { height: 26px; padding: 3px 6px; background: #191a1b; border: 1px solid #3994bcb3; border-radius: 6px; color: #555; }
.pick .rows { padding: 0 6px 7px; line-height: 22px; }
.pick .row { border-radius: 3px; padding: 0 6px 0 11px; display: flex; align-items: center; justify-content: space-between; position: relative; }
.pick .row.line::before { content: ""; position: absolute; left: 0; right: 0; top: 0; border-top: 1px solid #2a2b2c; }
.pick .row.focused { background: #297aa0; color: #fff; }
.pick .main { display: flex; align-items: center; height: 22px; white-space: pre; }
.pick .main .ci { margin-right: 4px; color: #8c8c8c; }
.pick .description { opacity: .7; margin-left: .5em; font-size: .9em; }
.pick .detail { opacity: .7; height: 22px; line-height: 17px; }
.pick .focused .description, .pick .focused .detail { opacity: 1; }
.pick .group { font-size: 11px; margin-right: 4px; }
`;

const page = (body, css = '') => `<!doctype html><html lang="en"><meta charset="utf-8"><style>${CSS}${css}</style><body>${body}</body></html>`;

export function buildPages(format, iconSvg) {
  const statusItem = (id, state, hovered) => {
    const level = format.level(format.headline(state[id].windows, NOW));
    const text = label(format.statusText(id, state[id], NOW));
    return `<div class="item ${level} ${hovered ? 'hovered' : ''}">${text}</div>`;
  };
  const statusBar = (state, { left = false, hovered } = {}) => `<div class="bar"><div>${
    left ? `<div class="item">${label('$(git-branch) main')}</div><div class="item">${label('$(error) 0 $(warning) 0')}</div>` : ''
  }</div><div>${statusItem('claude', state, hovered === 'claude')}${statusItem('codex', state, hovered === 'codex')}<div class="item edge">${icon('bell')}</div></div></div>`;

  // Renders just the markdown that tooltipMarkdown() writes: bold, a table, code and plain text.
  const inline = (text) =>
    escape(text)
      .replace(/^\*\*(.+)\*\*$/, '<strong>$1</strong>')
      .replace(/^`(.+)`$/, '<code>$1</code>')
      .replace(/\\([^\w\s])/g, '$1');
  const hover = (id, state) => {
    const blocks = format.tooltipMarkdown(id, state[id], NOW, LOCALE).split('\n\n').map((block) => {
      if (!block.startsWith('|')) return `<p>${inline(block)}</p>`;
      const [head, align, ...rows] = block.split('\n').map((line) => line.slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim()));
      const cells = (row, tag) =>
        `<tr>${row.map((cell, i) => `<${tag} align="${align[i].startsWith(':') ? 'left' : 'right'}">${inline(cell)}</${tag}>`).join('')}</tr>`;
      return `<table><thead>${cells(head, 'th')}</thead><tbody>${rows.map((row) => cells(row, 'td')).join('')}</tbody></table>`;
    });
    return `<div class="hover">${blocks.join('')}<p><a>Refresh</a></p></div>`;
  };

  // The same rows, in the same order, as show() in src/extension.ts.
  const list = (state) => {
    const rows = [];
    for (const [id, name] of [['claude', 'Claude'], ['codex', 'Codex']]) {
      format.pickRows(state[id], NOW, LOCALE).forEach((row, i) => rows.push({ ...row, group: i === 0 ? name : undefined }));
      rows.push({ label: `$(history) ${format.updatedText(state[id].fetchedAt, NOW)}`, description: format.noteText(id, state[id]) });
    }
    rows.push({ label: '$(refresh) Refresh', group: '' }, { label: '$(gear) Settings' });
    const html = rows.map((row, i) => `<div class="row ${i === 0 ? 'focused' : row.group !== undefined ? 'line' : ''}"><div>
      <div class="main">${label(row.label)}${row.description ? `<span class="description">${escape(row.description)}</span>` : ''}</div>
      ${row.detail ? `<div class="detail">${escape(row.detail)}</div>` : ''}</div>${row.group ? `<div class="group">${row.group}</div>` : ''}</div>`);
    return `<div class="pick"><div class="title">AI Usage</div><div class="head"><div class="input">Your plan limits</div></div><div class="rows">${html.join('')}</div></div>`;
  };

  const state = (caption, hint, sample) =>
    `<div class="state"><div class="caption"><b>${caption}</b><span>${hint}</span></div><div class="strip">${statusBar(sample)}</div></div>`;

  return [
    {
      file: 'icon.png', width: 256, height: 256, scale: 1,
      html: page(`<div class="icon">${iconSvg}</div>`, '.icon svg { display: block; }'),
    },
    {
      file: 'banner.png', width: 1280, height: 640, scale: 1,
      html: page(
        `<div class="banner"><div class="brand"><div class="mark">${iconSvg}</div><div><h1>AI Usage</h1></div></div>
         <p class="line">Claude and Codex limits in your VS Code status bar</p>
         <div class="strip">${statusBar(YELLOW, { left: true })}</div></div>`,
        `.banner { width: 1280px; height: 640px; position: relative; color: #182c4d; font-family: Bahnschrift, "DIN Alternate", "Segoe UI", system-ui, sans-serif;
           background: linear-gradient(#f3efe4 0 458px, #24457a 458px); }
         .brand { position: absolute; left: 96px; top: 76px; display: flex; align-items: center; gap: 40px; }
         .mark svg { display: block; width: 176px; height: 176px; }
         h1 { margin: 0; font-size: 164px; line-height: 176px; font-weight: 600; letter-spacing: -3px; }
         .line { position: absolute; left: 96px; top: 294px; margin: 0; font-size: 47px; line-height: 58px; }
         .strip { position: absolute; left: 96px; top: 424px; width: 418.46px; transform: scale(2.6); transform-origin: 0 0; border-radius: 4px; overflow: hidden;
           font-family: "Segoe UI", system-ui, sans-serif; box-shadow: 0 5px 14px rgba(8, 18, 38, .35); }`,
      ),
    },
    {
      file: 'status-bar.png', width: 800, height: 266, scale: 2,
      html: page(
        `<div class="canvas states">${state('Normal', 'Below 75%', NORMAL)}${state('Yellow', 'From 75%', YELLOW)}${state('Red', 'From 90%', RED)}</div>`,
        `.states { height: 266px; padding: 32px 40px; display: flex; flex-direction: column; justify-content: space-between; }
         .state { display: flex; align-items: center; justify-content: space-between; }
         .caption b { display: block; font-size: 18px; line-height: 24px; font-weight: 600; color: #ededed; }
         .caption span { font-size: 15px; line-height: 22px; color: #a6a6a6; }
         .strip { width: 290px; zoom: 1.9; border: 1px solid #2a2b2c; border-radius: 4px; overflow: hidden; }`,
      ),
    },
    {
      file: 'hover.png', width: 800, height: 352, scale: 2,
      html: page(
        `<div class="canvas scene"><div class="float">${hover('claude', NORMAL)}</div><div class="strip">${statusBar(NORMAL, { left: true, hovered: 'claude' })}</div></div>`,
        `/* At this zoom the blocks of the bar land on whole pixels, so they join without seams. */
         .scene { height: 352px; }
         .float { position: absolute; right: 24px; bottom: 32px; zoom: 1.679; }
         .strip { position: absolute; left: 0; right: 0; bottom: 0; zoom: 1.679; border-top: 1px solid #2a2b2c; }`,
      ),
    },
    {
      file: 'list.png', width: 800, height: 500, scale: 2,
      html: page(
        `<div class="canvas scene"><div class="center">${list(RED)}</div></div>`,
        `.scene { height: 500px; display: grid; place-items: center; }
         .center { zoom: 1.2; }`,
      ),
    },
  ];
}
