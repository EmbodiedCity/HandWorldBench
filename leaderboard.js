'use strict';

const scopes = {
  all: ['All embodiments', 500],
  human: ['Human hands', 322],
  handson: ['Simulated hands', 108],
  real_robot: ['Real robot', 70],
};
// Evaluated conditioning interfaces in Appendix G.
const modelTypes = {
  'CogVideoX1.5': 'TI2V',
  'HunyuanVideo 1.5': 'TI2V',
  'Wan2.1': 'TI2V',
  'Wan2.2': 'TI2V',
  // Added Nov 27, 2026: VPP2 Stage-1 video checkpoint (vpp2-video-stage1-49f).
  'VPP2 Stage-1': 'TI2V',
  'DWM': 'Hand-conditioned',
  'EgoHOI': 'Hand-conditioned',
  'EgoSim': 'Hand-conditioned',
  'Hand2World': 'Hand-conditioned',
  'JointControlVideo': 'Hand-conditioned',
  'PAM': 'Hand-conditioned',
  'RynnWorld-Teleop': 'Hand-conditioned',
  // Added Dec 4, 2026: LynnReal-Hand-Base-1.0 and LynnReal-Hand-Fast-preview.
  'LynnReal-Hand-Base': 'Hand-conditioned',
  'LynnReal-Hand-Fast': 'Hand-conditioned',
};
// Model tracks are filtered views of the same board; 'all' is the default.
const tracks = {
  all: { label: 'All models', type: null },
  ti2v: { label: 'TI2V', type: 'TI2V' },
  'hand-conditioned': { label: 'Hand-conditioned', type: 'Hand-conditioned' },
};
const trackNotes = {
  all: count => count + ' models in one ranking: TI2V models and hand-conditioned models side by side. Pick a track to rank each group on its own.',
  ti2v: count => 'Input: task text and the first RGB frame. ' + count + ' models. Hand metrics such as Pose Control show how closely the generated hands follow the reference motion without receiving it.',
  'hand-conditioned': count => 'Input: task text, the first RGB frame, and hand motion. ' + count + ' models.',
};
// Short scope names used in shareable links such as leaderboard.html#ti2v/real-robot.
const scopeSlugs = { all: 'all', human: 'human', handson: 'simulated', real_robot: 'real-robot' };
const table = document.querySelector('#board-table');
const tableWrap = document.querySelector('.board-table-wrap');
const groupField = document.querySelector('#group-field');
const scaleNote = document.querySelector('#scale-note');
const statusMessage = document.querySelector('#board-status');
const metricNames = metricGroups.flatMap(group => group.metrics);
const scoreColumn = { id: 'score', label: 'HWBScore', value: row => row.score, digits: 2 };
let scores;
let track = 'all';
let scope = 'all';
let view = 'summary';
let group = 'all';
let sortKey = 'score';
let descending = true;
let openModel = null;


function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function columnsForView() {
  if (view === 'summary') {
    return [scoreColumn, ...metricGroups.map((g, index) => ({
      id: 'd' + index, label: g.name, value: row => row.dimensions[index], digits: 1,
    }))];
  }
  const groups = group === 'all' ? metricGroups : [metricGroups[group]];
  return [scoreColumn, ...groups.flatMap(g => g.metrics.map(label => {
    const index = metricNames.indexOf(label);
    return { id: 'm' + index, label, group: g.name, value: row => row.metrics[index], digits: 3 };
  }))];
}

function entriesFor(key, trackKey = track) {
  const type = tracks[trackKey].type;
  return type ? scores[key].filter(row => modelTypes[row.name] === type) : scores[key];
}

function rankMap(key, trackKey = track) {
  return new Map(entriesFor(key, trackKey).map((row, i) => [row.name, i + 1]));
}

function sortButton(col) {
  const cell = el('th');
  cell.scope = 'col';
  const button = el('button', 'sort-button');
  button.type = 'button';
  button.dataset.column = col.id;
  button.append(el('span', 'sort-label', col.label), el('span', 'sort-mark'));
  button.setAttribute('aria-label', 'Sort by ' + col.label);
  if (col.id === sortKey) {
    cell.setAttribute('aria-sort', descending ? 'descending' : 'ascending');
    button.querySelector('.sort-mark').textContent = descending ? '↓' : '↑';
  }
  cell.append(button);
  if (col === scoreColumn) cell.className = 'hwb-head';
  return cell;
}

function plainHeading(text, className) {
  const cell = el('th', className, text);
  cell.scope = 'col';
  return cell;
}

function renderHead(columns) {
  const head = table.tHead;
  head.replaceChildren();
  // One colgroup per render keeps the score columns evenly sized.
  table.querySelector('colgroup')?.remove();
  const cols = document.createElement('colgroup');
  for (const width of ['var(--w-rank)', 'var(--w-model)', 'var(--w-hwb)', ...columns.slice(1).map(() => 'auto')]) {
    const col = document.createElement('col');
    col.style.width = width;
    cols.append(col);
  }
  table.prepend(cols);
  const grouped = view === 'metrics' && group === 'all';
  const top = head.insertRow();
  const fixed = [plainHeading('Rank', 'rank-head'), plainHeading('Model', 'model-head'), sortButton(columns[0])];
  if (!grouped) {
    top.append(...fixed, ...columns.slice(1).map(sortButton));
    return;
  }
  fixed.forEach(cell => cell.rowSpan = 2);
  top.append(...fixed);
  top.className = 'group-row';
  for (const g of metricGroups) {
    const cell = el('th', 'group-head', g.name);
    cell.scope = 'colgroup';
    cell.colSpan = g.metrics.length;
    top.append(cell);
  }
  const second = head.insertRow();
  for (const col of columns.slice(1)) {
    const cell = sortButton(col);
    if (metricGroups.some(g => g.metrics[0] === col.label)) cell.classList.add('group-start');
    second.append(cell);
  }
}

function detailPanel(model, columnCount) {
  const row = el('tr', 'detail-row');
  row.id = 'detail-' + slug(model.name);
  const cell = row.insertCell();
  cell.colSpan = columnCount;
  const panel = el('div', 'detail-panel');

  const ranks = el('div', 'detail-ranks');
  ranks.append(el('h3', null, track === 'all' ? 'Rank by embodiment' : 'Rank by embodiment, ' + tracks[track].label + ' models'));
  const list = el('ol');
  for (const [key, [name]] of Object.entries(scopes)) {
    const pool = entriesFor(key);
    const entry = pool.find(r => r.name === model.name);
    const item = el('li');
    if (key === scope) item.setAttribute('aria-current', 'true');
    const position = pool.indexOf(entry) + 1;
    item.append(el('span', 'detail-scope', name), el('strong', null, '#' + position), el('span', 'detail-score', entry.score.toFixed(2)));
    item.setAttribute('aria-label', name + ': rank ' + position + ' of ' + pool.length + ', HWBScore ' + entry.score.toFixed(2));
    list.append(item);
  }
  ranks.append(list);

  const dims = el('div', 'detail-dims');
  dims.append(el('h3', null, 'Dimension scores, ' + scopes[scope][0].toLowerCase()));
  const bars = el('ul');
  metricGroups.forEach((g, index) => {
    const pool = entriesFor(scope);
    const values = pool.map(r => r.dimensions[index]);
    const best = Math.max(...values);
    const leader = pool.find(r => r.dimensions[index] === best).name;
    const value = model.dimensions[index];
    const item = el('li');
    const bar = el('span', 'dim-bar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = el('i');
    fill.style.width = value + '%';
    const tick = el('b');
    tick.style.left = best + '%';
    tick.title = 'Best: ' + leader + ', ' + best.toFixed(1);
    bar.append(fill, tick);
    item.append(el('span', 'dim-name', g.name), bar, el('span', 'dim-value', value.toFixed(1)));
    item.setAttribute('aria-label', g.name + ' ' + value.toFixed(1) + (value === best ? ', best in this view' : ', best is ' + leader + ' at ' + best.toFixed(1)));
    bars.append(item);
  });
  dims.append(bars, el('p', 'dim-key', 'The mark on each track shows the best score among ' + (track === 'all' ? 'all models' : tracks[track].label + ' models') + ' in this view.'));

  panel.append(ranks, dims);
  cell.append(panel);
  return row;
}

function renderTable({ grow = false } = {}) {
  if (!scores) return;
  const columns = columnsForView();
  if (!columns.some(col => col.id === sortKey)) { sortKey = 'score'; descending = true; }
  const [scopeName, count] = scopes[scope];
  const entries = entriesFor(scope);
  const ranks = rankMap(scope);
  const overallRanks = rankMap('all');
  const trackRanks = Object.fromEntries(Object.keys(tracks).filter(key => tracks[key].type).map(key => [tracks[key].type, rankMap(scope, key)]));
  const column = columns.find(col => col.id === sortKey);
  const sorted = [...entries].sort((left, right) => {
    const a = column.value(left), b = column.value(right);
    if (a === b) return ranks.get(left.name) - ranks.get(right.name);
    if (a == null) return 1;
    if (b == null) return -1;
    return descending ? b - a : a - b;
  });
  const ranges = new Map(columns.slice(1).map(col => {
    const values = entries.map(col.value).filter(v => v != null);
    return [col.id, [Math.min(...values), Math.max(...values)]];
  }));

  renderHead(columns);
  const body = table.tBodies[0];
  body.replaceChildren();
  const columnCount = columns.length + 2;
  for (const model of sorted) {
    const row = body.insertRow();
    const rank = ranks.get(model.name);
    const type = modelTypes[model.name] ?? 'Other';
    row.dataset.type = type;
    if (rank <= 3) row.dataset.podium = rank;

    const rankCell = row.insertCell();
    rankCell.className = 'rank';
    rankCell.append(el('span', 'rank-num', rank));
    if (scope !== 'all') {
      const shift = overallRanks.get(model.name) - rank;
      const delta = el('span', 'rank-shift');
      delta.dataset.dir = shift > 0 ? 'up' : shift < 0 ? 'down' : 'same';
      delta.textContent = shift > 0 ? '▲' + shift : shift < 0 ? '▼' + -shift : '';
      delta.title = shift === 0 ? 'Same rank as on all embodiments' : (shift > 0 ? 'Up ' : 'Down ') + Math.abs(shift) + ' from rank ' + overallRanks.get(model.name) + ' on all embodiments';
      delta.setAttribute('aria-label', delta.title);
      rankCell.append(delta);
    }

    const nameCell = row.insertCell();
    nameCell.className = 'model';
    const toggle = el('button', 'model-toggle');
    toggle.type = 'button';
    toggle.dataset.model = model.name;
    toggle.setAttribute('aria-expanded', openModel === model.name);
    toggle.setAttribute('aria-controls', 'detail-' + slug(model.name));
    toggle.append(el('span', 'model-name', model.name));
    if (track === 'all') {
      const typeTag = el('span', 'model-type');
      // On the combined board, also show the rank inside the model's own track.
      const inTrack = trackRanks[type]?.get(model.name);
      typeTag.dataset.type = type;
      typeTag.append(type);
      if (inTrack) {
        const tag = el('span', 'track-rank', '#' + inTrack);
        tag.title = 'Rank ' + inTrack + ' among ' + type + ' models';
        tag.setAttribute('aria-label', tag.title);
        typeTag.append(' ', tag);
      }
      toggle.append(typeTag);
    }
    nameCell.append(toggle);

    for (const col of columns) {
      const cell = row.insertCell();
      const value = col.value(model);
      if (col === scoreColumn) {
        cell.className = 'hwb';
        const bar = el('span', 'hwb-bar');
        bar.setAttribute('aria-hidden', 'true');
        const fill = el('i');
        fill.style.width = value + '%';
        bar.append(fill);
        cell.append(el('span', 'hwb-value', value.toFixed(2)), bar);
        continue;
      }
      cell.className = 'heat';
      if (metricGroups.some(g => g.metrics[0] === col.label) && view === 'metrics' && group === 'all') cell.classList.add('group-start');
      if (value == null) {
        cell.textContent = '—';
        cell.classList.add('empty');
        cell.setAttribute('aria-label', 'Not applicable');
        continue;
      }
      const [min, max] = ranges.get(col.id);
      const t = max > min ? (value - min) / (max - min) : 1;
      if (value === max) { cell.classList.add('best'); cell.title = 'Best in this column'; }
      const inner = el('span', 'heat-inner');
      const track = el('span', 'heat-track');
      track.setAttribute('aria-hidden', 'true');
      const fill = el('i');
      fill.style.width = Math.max(t * 100, 3) + '%';
      track.append(fill);
      inner.append(el('span', 'heat-value', value.toFixed(col.digits)), track);
      cell.append(inner);
    }
    if (openModel === model.name) body.append(detailPanel(model, columnCount));
  }

  const detail = view === 'metrics';
  table.classList.toggle('detail', detail);
  table.classList.toggle('grouped', detail && group === 'all');
  table.classList.toggle('grow', grow);
  document.querySelector('#board-caption').textContent = tracks[track].label + ', ' + scopeName + ', ' + (detail ? (group === 'all' ? 'all 17 metrics' : metricGroups[group].name) : 'six dimensions') + ', ranked by HWBScore';
  const modelCount = entries.length + ' ' + (track === 'all' ? '' : tracks[track].label + ' ') + 'models';
  document.querySelector('#scope-count').textContent = modelCount + ' evaluated on ' + count + ' ' + (scope === 'all' ? 'cases across three embodiments.' : scopeName.toLowerCase() + ' cases.') + (scope === 'all' ? '' : ' Arrows show the change from the rank on all embodiments.');
  document.querySelector('#track-note').textContent = trackNotes[track](entries.length);
  document.querySelector('#rankings').dataset.track = track;
  scaleNote.textContent = detail
    ? 'Individual metrics use the paper’s 0–1 scale; HWBScore uses 0–100. A dash marks a metric that does not apply to this subset. The bar under each score is scaled within its own column, and rank follows HWBScore.'
    : 'HWBScore and the six dimension scores use a 0–100 scale, higher is better. The bar under each score is scaled within its own column, and the bold navy bar marks the best score in that column. Select a column heading to sort.';
  if (column !== scoreColumn) {
    scaleNote.textContent = 'Sorted by ' + column.label + ' (' + (descending ? 'high to low' : 'low to high') + '). The rank column still follows HWBScore. ' + scaleNote.textContent;
  }
  syncPanelWidth();
}

function syncPanelWidth() {
  table.style.setProperty('--wrap-w', tableWrap.clientWidth + 'px');
}
new ResizeObserver(syncPanelWidth).observe(tableWrap);

function renderGroupChips() {
  const options = [['all', 'All'], ...metricGroups.map((g, i) => [String(i), g.name])];
  groupField.replaceChildren(...options.map(([value, label]) => {
    const chip = el('button', null, label);
    chip.type = 'button';
    chip.dataset.group = value;
    chip.setAttribute('aria-pressed', String(group) === value);
    return chip;
  }));
}

function changeView({ grow = true } = {}) {
  groupField.hidden = view !== 'metrics';
  document.querySelectorAll('[data-track]').forEach(button => button.setAttribute('aria-pressed', button.dataset.track === track));
  document.querySelectorAll('[data-scope]').forEach(button => button.setAttribute('aria-pressed', button.dataset.scope === scope));
  document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', button.dataset.view === view));
  renderGroupChips();
  tableWrap.scrollLeft = 0;
  renderTable({ grow });
}

function writeHash() {
  const path = track === 'all' && scope === 'all' ? '' : '#' + track + (scope === 'all' ? '' : '/' + scopeSlugs[scope]);
  history.replaceState(null, '', location.pathname + location.search + (path || '#rankings'));
}

// Returns true when the hash names a board view rather than a page section.
function readHash() {
  const [trackPart, scopePart] = decodeURIComponent(location.hash.slice(1)).split('/');
  if (!Object.hasOwn(tracks, trackPart)) return false;
  track = trackPart;
  scope = Object.keys(scopeSlugs).find(key => scopeSlugs[key] === scopePart) ?? 'all';
  return true;
}

document.querySelectorAll('[data-track]').forEach(button => button.onclick = () => {
  if (track === button.dataset.track) return;
  track = button.dataset.track;
  if (openModel && modelTypes[openModel] !== tracks[track].type && tracks[track].type) openModel = null;
  writeHash();
  changeView();
});
document.querySelectorAll('[data-scope]').forEach(button => button.onclick = () => {
  if (scope === button.dataset.scope) return;
  scope = button.dataset.scope;
  writeHash();
  changeView();
});
window.addEventListener('hashchange', () => {
  if (!readHash() || !scores) return;
  changeView();
  document.querySelector('#rankings').scrollIntoView();
});
document.querySelectorAll('[data-view]').forEach(button => button.onclick = () => {
  if (view === button.dataset.view) return;
  view = button.dataset.view;
  sortKey = 'score';
  descending = true;
  changeView({ grow: false });
});
groupField.onclick = event => {
  const chip = event.target.closest('[data-group]');
  if (!chip) return;
  group = chip.dataset.group === 'all' ? 'all' : Number(chip.dataset.group);
  changeView({ grow: false });
  groupField.querySelector('[data-group="' + chip.dataset.group + '"]').focus({ preventScroll: true });
};
table.tHead.onclick = event => {
  const button = event.target.closest('[data-column]');
  if (!button) return;
  const key = button.dataset.column;
  descending = key === sortKey ? !descending : true;
  sortKey = key;
  renderTable();
  table.tHead.querySelector('[data-column="' + key + '"]').focus({ preventScroll: true });
};
table.tBodies[0].onclick = event => {
  const toggle = event.target.closest('.model-toggle');
  if (!toggle) return;
  const name = toggle.dataset.model;
  openModel = openModel === name ? null : name;
  renderTable();
  table.querySelector('.model-toggle[data-model="' + CSS.escape(name) + '"]').focus({ preventScroll: true });
};

async function loadScores() {
  try {
    const response = await fetch('assets/leaderboard.json?v=lynnreal');
    if (!response.ok) throw new Error('Score data unavailable');
    scores = await response.json();
    const linked = readHash();
    changeView();
    statusMessage.hidden = true;
    if (linked) document.querySelector('#rankings').scrollIntoView();
  } catch {
    statusMessage.textContent = 'Scores could not be loaded. Reload the page to try again.';
  }
}
loadScores();

const newsFeed = document.querySelector('.news-feed');
const newsList = newsFeed.querySelector('.news-list');
// Each announcement is one list item with an ISO publication date.
const announcements = Array.from(newsList.children);
announcements.sort((a, b) =>
  b.querySelector('time').dateTime.localeCompare(a.querySelector('time').dateTime)
);
newsList.append(...announcements);
function updateNewsFade() {
  const remaining = newsFeed.scrollHeight - newsFeed.clientHeight - newsFeed.scrollTop;
  newsFeed.parentElement.classList.toggle('can-scroll', remaining > 2);
}
newsFeed.addEventListener('scroll', updateNewsFade, { passive: true });
newsFeed.addEventListener('toggle', updateNewsFade, true);
const newsObserver = new ResizeObserver(updateNewsFade);
newsObserver.observe(newsFeed);
newsObserver.observe(newsFeed.firstElementChild);

const requestForm = document.querySelector('#request-form');
const draft = document.querySelector('#email-draft');
const recipient = 'learnerwang04@gmail.com';
const copyStatus = document.querySelector('#copy-status');
let emailText = '';

requestForm.addEventListener('input', () => {
  draft.hidden = true;
  copyStatus.textContent = '';
});

requestForm.addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(requestForm);
  const fields = [
    ['Team', 'team'], ['Organization', 'organization'],
    ['Contact', 'contact'], ['Reply email', 'email'], ['Model and version', 'model'],
    ['Model interface', 'kind'], ['Additional contact', 'alternate'], ['WeChat ID', 'wechat'],
    ['Source repository', 'repo'], ['Commit or release', 'revision'],
    ['Model weights', 'weights'], ['Checkpoint version', 'checkpoint'],
    ['Inputs and evaluation setup', 'setup'], ['Reproduction instructions', 'run'],
  ];
  const subject = '[HandWorldBench evaluation] ' + data.get('model').trim() + ' | ' + data.get('team').trim();
  const body = ['Dear HandWorldBench team,', '', 'Please evaluate the following model across all three embodiments.', '',
    ...fields.filter(([, key]) => data.get(key).trim()).map(([label, key]) => label + ': ' + data.get(key).trim()),
  ].join('\r\n');
  emailText = 'To: ' + recipient + '\r\nSubject: ' + subject + '\r\n\r\n' + body;
  document.querySelector('#draft-to').textContent = 'To: ' + recipient;
  document.querySelector('#draft-subject').textContent = 'Subject: ' + subject;
  document.querySelector('#draft-body').value = body;
  document.querySelector('#open-email').href = 'mailto:' + recipient + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  draft.hidden = false;
  document.querySelector('#draft-body').focus();
});

document.querySelector('#copy-email').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(emailText);
    copyStatus.textContent = 'Email copied with recipient and subject.';
  } catch {
    const field = document.querySelector('#draft-body');
    field.focus();
    field.select();
    copyStatus.textContent = 'Copy the selected body and use the recipient and subject shown above.';
  }
});
