#!/usr/bin/env node
// Build the jehlp.net pages: the landing page and one page for each painting that has an
// about.json. The pages are checked in, because GitHub Pages serves the repository as it is.
//
//   node tools/build-site.js
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SITE = 'https://jehlp.net/ai-painting/';
const THEME = 'https://jehlp.net/site-theme/v2/';
const THEME_VERSION = '20261108-justify';
const COMPONENTS_VERSION = '20261105-math3';

// The brush test is not a painting: it has its own tab, Brushes.
const BRUSHES = 'brush-test';

const read = (file) => fs.readFileSync(path.join(ROOT, file));
const stamp = (file) => crypto.createHash('sha1').update(read(file)).digest('hex').slice(0, 8);
const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Sample actual brush colors from the recording. Keep frequently used
// colors first, skipping near duplicates, then lay them out dark to light.
function palette(strokes) {
  const counts = new Map();
  for (const { color } of strokes) {
    if (/^#[0-9a-f]{6}$/i.test(color)) counts.set(color, (counts.get(color) || 0) + 1);
  }
  const picked = [];
  for (const [color] of [...counts].sort((a, b) => b[1] - a[1])) {
    const rgb = color.slice(1).match(/../g).map((channel) => parseInt(channel, 16));
    if (picked.some((p) => rgb.every((v, i) => Math.abs(v - p.rgb[i]) < 48))) continue;
    picked.push({ color, rgb, light: .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2] });
    if (picked.length === 6) break;
  }
  return picked.sort((a, b) => a.light - b.light).map((p) => p.color);
}

function paintings() {
  const dir = path.join(ROOT, 'paintings');
  return fs.readdirSync(dir)
    .filter((slug) => fs.existsSync(path.join(dir, slug, 'about.json')))
    .map((slug) => {
      const about = JSON.parse(read(`paintings/${slug}/about.json`));
      const data = JSON.parse(read(`paintings/${slug}/painting.json`));
      const strokes = data.strokes.length.toLocaleString('en-US');
      const fill = (text) => text.replace(/\{strokes\}/g, strokes);
      return { slug, ...about, palette: palette(data.strokes), width: data.width, height: data.height, summary: fill(about.summary), text: about.text.map(fill) };
    })
    .sort((a, b) => a.order - b.order);
}

// The gallery needs a smaller file than the full-size poster on the player.
function picture(p, preview = false) {
  const source = path.join(ROOT, 'paintings', p.slug, 'painting.png');
  const file = `assets/${preview ? 'previews' : 'paintings'}/${p.slug}.jpg`;
  const out = path.join(ROOT, file);
  if (!fs.existsSync(out) || fs.statSync(out).mtimeMs < fs.statSync(source).mtimeMs) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const resize = preview ? ['--resampleWidth', String(Math.min(p.width, 800))] : [];
    execFileSync('sips', [...resize, '-s', 'format', 'jpeg', '-s', 'formatOptions', preview ? '82' : '90', source, '--out', out], { stdio: 'ignore' });
  }
  return file;
}

const utility = '<span class="site-utility-pair"><a class="site-home" href="https://jehlp.net/" aria-label="Home — jehlp.net" title="Home — jehlp.net"><span aria-hidden="true">✳</span></a><button class="theme-toggle" type="button" data-theme-toggle aria-label="Use dark theme"></button></span>';
// The three parts of AI Painting. Each is a page, and the tab of the page is marked.
function tabs(current, up) {
  const tab = (key, href, label) => `<a href="${up}${href}"${key === current ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<nav class="tabs" aria-label="AI Painting">${tab('paintings', '', 'Paintings')}${tab('brushes', BRUSHES + '/', 'Brushes')}${tab('canvas', 'canvas/', 'Canvas')}${utility}</nav>`;
}


// The link preview: a painting shows as a large picture, and a page without one shows the
// AI Painting symbol card of the site theme.
function head({ title, description, url, image, up, components, picture }) {
  const preview = picture
    ? { src: `${SITE}${image}`, width: picture.width, height: picture.height, alt: picture.alt, card: 'summary_large_image' }
    : { src: 'https://jehlp.net/site-theme/v2/cards/ai-painting.png', width: 600, height: 600, alt: 'The AI Painting symbol', card: 'summary' };
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#fbfaf7">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title.replace(/ · jehlp\.net$/, ''))}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${url}"><meta property="og:site_name" content="jehlp.net"><meta property="og:image" content="${preview.src}"><meta property="og:image:width" content="${preview.width}"><meta property="og:image:height" content="${preview.height}"><meta property="og:image:alt" content="${esc(preview.alt)}"><meta name="twitter:card" content="${preview.card}">
<link rel="canonical" href="${url}">
<link rel="icon" href="${up}assets/favicon.png" type="image/png">
<script src="${THEME}theme.js?v=${THEME_VERSION}"></script>
<link rel="stylesheet" href="${THEME}base.css?v=${THEME_VERSION}">${components ? `
<link rel="stylesheet" href="${THEME}components.css?v=${COMPONENTS_VERSION}">` : ''}
<link rel="stylesheet" href="${up}assets/page.css?v=${stamp('assets/page.css')}">${components ? `
<script src="${THEME}components.js?v=${COMPONENTS_VERSION}" defer></script>` : ''}
</head>`;
}

function landing(all) {
  const list = all.filter((p) => p.slug !== BRUSHES);
  const shape = (p) => +(p.width / p.height).toFixed(4);
  const sizes = [2, 3, 4].map(columns => {
    const cells = Array.from({ length: columns }, (_, i) => {
      const x = i * 24 / columns, width = 24 / columns - 1.5;
      return `<path d="M${x} 2h${width}v6H${x}zM${x} 10h${width}v6H${x}z"/>`;
    }).join('');
    return `<label title="${columns} columns"><input class="sr-only" type="radio" name="columns" value="${columns}" aria-label="${columns} columns"${columns === 3 ? ' checked' : ''}><svg viewBox="0 0 22.5 18" aria-hidden="true">${cells}</svg></label>`;
  }).join('');
  const works = list.map((p, index) => {
    const src = picture(p), small = picture(p, true);
    const responsive = p.width > 800
      ? ` srcset="${small}?v=${stamp(small)} 800w, ${src}?v=${stamp(src)} ${p.width}w" sizes="(max-width: 42rem) 100vw, (max-width: 60rem) 50vw, 36rem"`
      : '';
    return `<figure style="--ar: ${shape(p)}"><a href="${p.slug}/"><img src="${small}?v=${stamp(small)}"${responsive} width="${p.width}" height="${p.height}"${index >= 3 ? ' loading="lazy"' : ' fetchpriority="high"'} alt="${esc(p.alt)}"></a><figcaption><a href="${p.slug}/">${esc(p.title).replace(/^(.+?:) (.+)$/, '<strong>$1</strong> $2')}</a></figcaption></figure>`;
  }).join('\n');
  return `${head({ title: 'AI Painting · jehlp.net', description: 'Paintings that an AI makes with brush strokes only, each with a playback of all its strokes.', url: SITE, image: `assets/paintings/${list[0].slug}.jpg`, picture: list[0], up: '' })}
<body>
<a class="skip-link" href="#main">Skip to the paintings</a>
<header class="site-header site-header--identity">
  <div class="site-brand">
    <img class="site-mark" src="assets/mark.png" width="32" height="32" alt="">
    <h1 class="site-title">AI Painting</h1>
  </div>
  ${tabs('paintings', '')}
</header>

<main id="main" class="page">
<div class="intro">
  <div class="prose">
    <p>Claude programs each painting one brush stroke at a time, without an image generator. Open a painting to watch it take shape or download the video.</p>
  </div>
  <div class="gallery-options">
    <fieldset class="columns"><legend class="sr-only">Paintings per row</legend>${sizes}</fieldset>
    <details class="prose brush-limits">
      <summary>Canvas and brush limits</summary>
      <p>The canvas measures up to 1,600 pixels on its long side. Brushes can use any color and must be at least 4 pixels wide at half strength. Each stroke must span at least 12 pixels and at least twice the brush width.</p>
    </details>
  </div>
</div>

<section class="works" aria-label="Paintings" style="--widest: ${Math.max(...list.map(shape))}">
${works}
</section>
</main>

</body></html>
`;
}

function page(p, previous, next) {
  const adjacent = (item, rel, label) => {
    if (!item) return '';
    const image = picture(item, true);
    return `<a href="../${item.slug}/" rel="${rel}"><img src="../${image}?v=${stamp(image)}" alt="" width="${item.width}" height="${item.height}"><span><small>${label}</small>${esc(item.title)}</span></a>`;
  };
  const src = picture(p), data = `paintings/${p.slug}/painting.json`, brushes = p.slug === BRUSHES;
  return `${head({ title: `${p.title} · AI Painting · jehlp.net`, description: p.summary, url: `${SITE}${p.slug}/`, image: src, picture: p, up: '../', components: true })}
<body>
<a class="skip-link" href="#main">Skip to the painting</a>
<header class="site-header site-header--identity">
  <div class="site-brand">
    <img class="site-mark" src="../assets/mark.png" width="32" height="32" alt="">
    <span class="site-title">AI Painting</span>
  </div>
  ${brushes ? tabs('brushes', '../') : `<nav aria-label="Painting navigation">
    <a href="../">All paintings</a>${utility}
  </nav>`}
</header>

<main id="main" class="page">
<article class="work" data-player data-src="../${data}?v=${stamp(data)}" data-name="${p.slug}" style="--ar: ${+(p.width / p.height).toFixed(4)}">
<h1 class="work-title${brushes ? ' sr-only' : ''}">${esc(p.title)}</h1>
<div class="work-picture">
<div class="player-frame" data-role="frame">
  <canvas data-role="view" width="${p.width}" height="${p.height}"></canvas>
  <img data-role="poster" src="../${src}?v=${stamp(src)}" width="${p.width}" height="${p.height}" alt="${esc(p.alt)}">
  <div class="player-tip" data-role="tip"></div>
</div>
<div class="player-controls" hidden>
  <button type="button" data-role="play"><span data-role="play-text">Play</span></button>
  <div class="player-track"><input type="range" data-role="seek" min="0" max="1000" step="1" value="1000" aria-label="Timeline"><div class="player-ticks" data-role="ticks"></div></div>
  <span class="player-time" data-role="time"></span>
  <span class="player-pass" data-role="pass"></span>
  <label class="sr-only" for="length">Playback length</label>
  <select id="length" data-role="speed" data-ui-select></select>
  <button type="button" data-role="download">Download video</button>
</div>
<p class="player-status" data-role="status" role="status" aria-live="polite"></p>
</div>
<div class="prose work-text">
${p.palette.length ? `<div class="swatches" role="img" aria-label="Brush colors from the painting">${p.palette.map((color) => `<span style="background:${color}"></span>`).join('')}</div>` : ''}
${p.text.map((t) => `<p>${esc(t)}</p>`).join('\n')}
<a class="full-picture" href="../${src}?v=${stamp(src)}">Full image <span>${p.width} × ${p.height}</span></a>
${brushes || !(previous || next) ? '' : `<nav class="nearby-works" aria-label="Adjacent paintings">
  ${[adjacent(previous, 'prev', 'Previous'), adjacent(next, 'next', 'Next')].filter(Boolean).join('\n  ')}
</nav>`}
</div>
</article>
</main>

<script src="../engine/paint-engine.js?v=${stamp('engine/paint-engine.js')}" defer></script>
<script src="../player/player.js?v=${stamp('player/player.js')}" defer></script>
<script src="../assets/page.js?v=${stamp('assets/page.js')}" defer></script>
</body></html>
`;
}

// The canvas: the painting tool for people, with the same brushes and rules.
function canvasPage(list) {
  const option = (value, label, selected) => `<option value="${value}"${selected ? ' selected' : ''}>${label}</option>`;
  const brushes = [['round', 'Round'], ['soft', 'Soft'], ['flat', 'Flat'], ['bristle', 'Bristle'], ['dry', 'Dry'], ['wash', 'Wash'], ['blend', 'Blend']];
  return `${head({ title: 'Canvas · AI Painting · jehlp.net', description: 'Paint with the brushes and the rules of the AI paintings, then play back your strokes.', url: `${SITE}canvas/`, image: `assets/paintings/${list[0].slug}.jpg`, up: '../', components: true })}
<body>
<a class="skip-link" href="#main">Skip to the canvas</a>
<header class="site-header site-header--identity">
  <div class="site-brand">
    <img class="site-mark" src="../assets/mark.png" width="32" height="32" alt="">
    <span class="site-title">AI Painting</span>
  </div>
  ${tabs('canvas', '../')}
</header>

<main id="main" class="page">
<h1 class="sr-only">Canvas</h1>
<noscript><p>The canvas needs JavaScript.</p></noscript>
<div class="studio" data-studio hidden>
<div class="studio-bar">
  <div class="ui-toolbar studio-tools">
    <label class="ui-field">Brush<select data-role="brush" data-ui-select>${brushes.map(([value, label]) => option(value, label, value === 'bristle')).join('')}</select></label>
    <label class="ui-field">Color<input type="color" data-role="color" value="#27496d"></label>
    <label class="ui-field studio-range"><span>Width <output data-role="width-value"></output></span><input type="range" data-role="width" min="0" max="1000" step="1"></label>
    <label class="ui-field studio-range"><span>Opacity <output data-role="opacity-value"></output></span><input type="range" data-role="opacity" min="5" max="100" step="1" value="100"></label>
  </div>
  <canvas class="brush-sample" data-role="sample" width="288" height="90" aria-label="Brush preview" role="img"></canvas>
  <div class="studio-actions">
    <button type="button" data-role="undo" disabled>Undo</button>
    <button type="button" data-role="redo" disabled>Redo</button>
    <button type="button" data-role="new">New canvas</button>
    <button type="button" data-role="save" disabled>Download image</button>
    <button type="button" data-role="play" disabled>Play back</button>
  </div>
</div>
<div class="studio-frame" data-role="frame"><canvas data-role="view"></canvas><canvas data-role="guide"></canvas><div class="player-tip" data-role="tip"></div></div>
<p class="player-status" data-role="status" role="status" aria-live="polite"></p>
<div data-role="player"></div>
</div>
</main>

<dialog id="new-canvas" class="ui-dialog studio-dialog" data-dialog aria-labelledby="new-canvas-title">
<form method="dialog" class="ui-dialog-dismiss"><button aria-label="Close">×</button></form>
<form method="dialog" class="ui-dialog-body studio-new">
<h2 id="new-canvas-title">New canvas</h2>
<p data-role="replace">The new canvas replaces this painting.</p>
<div class="ui-toolbar">
  <label class="ui-field">Shape<select name="shape" data-ui-select>${option('wide', 'Wide', true)}${option('square', 'Square')}${option('tall', 'Tall')}</select></label>
  <label class="ui-field">Background<input type="color" name="background" value="#f1ebdd"></label>
  <button value="new">New canvas</button>
</div>
</form>
</dialog>

<template id="playback">
<div class="studio-player">
<div class="player-frame" data-role="frame"><canvas data-role="view"></canvas><div class="player-tip" data-role="tip"></div></div>
<div class="player-controls">
  <button type="button" data-role="play"><span data-role="play-text">Play</span></button>
  <div class="player-track"><input type="range" data-role="seek" min="0" max="1000" step="1" value="0" aria-label="Timeline"><div class="player-ticks" data-role="ticks"></div></div>
  <span class="player-time" data-role="time"></span>
  <label class="sr-only" for="playback-length">Playback length</label>
  <select id="playback-length" data-role="speed" data-ui-select></select>
  <button type="button" data-role="download">Download video</button>
</div>
<p class="player-status" data-role="status" role="status" aria-live="polite"></p>
</div>
</template>

<script src="../engine/paint-engine.js?v=${stamp('engine/paint-engine.js')}" defer></script>
<script src="../player/player.js?v=${stamp('player/player.js')}" defer></script>
<script src="../assets/canvas.js?v=${stamp('assets/canvas.js')}" defer></script>
</body></html>
`;
}

// Every generated page, as { 'path/from/root.html': text }.
function pages() {
  const list = paintings(), out = { 'index.html': landing(list), 'canvas/index.html': canvasPage(list) };
  const works = list.filter((p) => p.slug !== BRUSHES);
  works.forEach((p, index) => {
    out[`${p.slug}/index.html`] = page(p, works[index - 1], works[index + 1]);
  });
  const brushes = list.find((p) => p.slug === BRUSHES);
  if (brushes) out[`${BRUSHES}/index.html`] = page(brushes);
  return out;
}

if (require.main === module) {
  const out = pages();
  for (const [file, text] of Object.entries(out)) {
    fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, file), text);
  }
  console.log(Object.keys(out).join(', '));
}

module.exports = { pages, paintings, BRUSHES };
