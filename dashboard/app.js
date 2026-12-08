(() => {
  'use strict';

  // Token Launch Radar dashboard, model v7.
  // Reads the sealed dataset from window.RADAR and renders the board,
  // the live-token view, detail drawers and a compare tray. All
  // state lives in the URL hash so a view can be shared as a link.

  const data = window.RADAR;
  if (!data) throw Error('Radar dataset is missing');

  const board = data.rows;
  const live = data.live_rows || [];
  const bySlug = new Map(board.map(row => [row.slug, row]));
  const element = id => document.getElementById(id);
  const MAX_PINS = 3;

  const state = {
    query: '',
    category: '',
    chain: '',
    risk: '',
    seasoning: '',
    watch: false,
    tab: 'board',
    slug: '',
    sort: 'rank',
    direction: 1,
    pins: [],
  };

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character]);
  }

  function dollars(value) {
    if (value == null) return '—';
    const number = Number(value);
    const size = Math.abs(number);
    if (size >= 1e12) return `$${(number / 1e12).toFixed(2)}T`;
    if (size >= 1e9) return `$${(number / 1e9).toFixed(2)}B`;
    if (size >= 1e6) return `$${(number / 1e6).toFixed(2)}M`;
    if (size >= 1e3) return `$${(number / 1e3).toFixed(1)}K`;
    return `$${Math.round(number).toLocaleString()}`;
  }

  function percent(value) {
    if (value == null) return '—';
    return `${value > 0 ? '+' : ''}${Number(value).toFixed(1)}%`;
  }

  function sharePercent(value) {
    if (value == null) return '—';
    return `${(100 * value).toFixed(1)}%`;
  }

  function readRoute() {
    const params = new URLSearchParams(location.hash.slice(1));
    state.query = params.get('q') || '';
    state.category = params.get('category') || '';
    state.chain = params.get('chain') || '';
    state.risk = params.get('risk') || '';
    state.seasoning = params.get('seasoning') || '';
    state.watch = params.get('wl') === '1';
    state.tab = params.get('tab') === 'live' ? 'live' : 'board';
    state.slug = params.get('p') || '';
    const pinText = params.get('pins') || '';
    state.pins = pinText
      .split(',')
      .map(slug => slug.trim())
      .filter(slug => slug && bySlug.has(slug))
      .slice(0, MAX_PINS);
  }

  function writeRoute() {
    const params = new URLSearchParams();
    if (state.query) params.set('q', state.query);
    if (state.category) params.set('category', state.category);
    if (state.chain) params.set('chain', state.chain);
    if (state.risk) params.set('risk', state.risk);
    if (state.seasoning) params.set('seasoning', state.seasoning);
    if (state.watch) params.set('wl', '1');
    if (state.tab === 'live') params.set('tab', 'live');
    if (state.slug) params.set('p', state.slug);
    if (state.pins.length) params.set('pins', state.pins.join(','));
    const hash = params.toString();
    history.replaceState(null, '', hash ? `#${hash}` : location.pathname + location.search);
  }

  function initialise() {
    const categories = [...new Set(board.map(r => r.category || 'Uncategorised'))].sort();
    const chains = [...new Set(board.flatMap(r => r.chains || []))].sort();
    element('category').innerHTML =
      '<option value="">All categories</option>' +
      categories.map(name => `<option>${escapeHtml(name)}</option>`).join('');
    element('chain').innerHTML =
      '<option value="">All chains</option>' +
      chains.map(name => `<option>${escapeHtml(name)}</option>`).join('');
    element('model-version').textContent = data.model_version;
    element('model-tag').textContent = data.model_version;
    element('as-of').textContent = `SNAPSHOT · ${data.as_of}`;
    element('stat-watch').textContent = `${data.watchlist_size} / ${data.watchlist_size}`;
    element('stat-board').textContent = data.board_size.toLocaleString();
    element('stat-early').textContent = data.early_size.toLocaleString();
    element('stat-live').textContent = data.live_size.toLocaleString();
    element('stat-tvl').textContent = dollars(board.reduce((sum, r) => sum + r.tvl_usd, 0));
    element('tab-board-count').textContent = data.board_size;
    element('tab-live-count').textContent = data.live_size;
    element('multiples').innerHTML = data.category_multiples.map(entry => {
      const dispersionText = entry.dispersion == null
        ? 'dispersion — (too few comparables)'
        : `dispersion ${Number(entry.dispersion).toFixed(2)} (IQR ÷ median)`;
      return `<div class="radar-multiple">
        <span>${escapeHtml(entry.category || 'Uncategorised')} <small>· ${entry.live_count} comparables</small></span>
        <b>${Number(entry.multiple).toFixed(4)}×</b>
        <em class="heat-${escapeHtml(entry.heat_band.toLowerCase())}">${escapeHtml(entry.heat_band)} ${percent(entry.median_change_7d)}</em>
        <em>Positive breadth ${entry.positive_share == null ? '—' : `${(100 * entry.positive_share).toFixed(0)}%`}</em>
        <em class="confidence-${escapeHtml(String(entry.confidence || 'Low').toLowerCase())}">Multiple confidence ${escapeHtml(entry.confidence || 'Low')} · ${dispersionText}</em>
      </div>`;
    }).join('');
    element('formula').textContent =
      'TVL × confidence-shrunk category multiple × quality-adjusted relative momentum × seasoning × chain quality × category heat × category breadth. Stability informs risk-adjusted value; risk, stability, chain concentration and multiple confidence inform downside value.';
    element('live-count').textContent = `${live.length} token-bearing protocols`;
    renderLive();
    readRoute();
    syncControls();
    bindEvents();
    renderBoard();
  }

  function syncControls() {
    element('search').value = state.query;
    element('category').value = state.category;
    element('chain').value = state.chain;
    element('risk-filter').value = state.risk;
    element('seasoning-filter').value = state.seasoning;
    element('watchlist').checked = state.watch;
    document.querySelectorAll('.radar-tab').forEach(button => {
      button.classList.toggle('is-active', button.dataset.tab === state.tab);
    });
    element('board-view').classList.toggle('is-hidden', state.tab !== 'board');
    element('live-view').classList.toggle('is-hidden', state.tab !== 'live');
  }

  function filteredRows() {
    const query = state.query.toLowerCase();
    return board
      .filter(row => {
        const haystack = [row.name, row.slug, row.category, ...row.chains].join(' ').toLowerCase();
        return (
          (!query || haystack.includes(query)) &&
          (!state.category || (row.category || 'Uncategorised') === state.category) &&
          (!state.chain || row.chains.includes(state.chain)) &&
          (!state.risk || row.risk_rating === state.risk) &&
          (!state.seasoning || row.seasoning_badge === state.seasoning) &&
          (!state.watch || row.watchlist)
        );
      })
      .sort((a, b) => {
        let left = a[state.sort];
        let right = b[state.sort];
        if (state.sort === 'name') {
          left = a.name.toLowerCase();
          right = b.name.toLowerCase();
        }
        if (state.sort === 'chains') {
          left = a.chains.length;
          right = b.chains.length;
        }
        if (left == null) left = -Infinity;
        if (right == null) right = -Infinity;
        const order = left < right ? -1 : left > right ? 1 : a.rank - b.rank;
        return order * state.direction;
      });
  }

  function isPinned(slug) {
    return state.pins.includes(slug);
  }

  function togglePin(slug) {
    if (isPinned(slug)) {
      state.pins = state.pins.filter(entry => entry !== slug);
    } else if (state.pins.length < MAX_PINS) {
      state.pins = [...state.pins, slug];
    } else {
      return;
    }
    writeRoute();
    renderBoard();
  }

  function rowMarkup(row) {
    const tone = row.change_7d == null || row.change_7d === 0
      ? 'is-neutral'
      : row.change_7d > 0 ? 'is-positive' : 'is-negative';
    const pinned = isPinned(row.slug);
    const pinLabel = pinned ? 'Pinned' : 'Pin';
    const pinDisabled = !pinned && state.pins.length >= MAX_PINS;
    return `<tr data-slug="${escapeHtml(row.slug)}" class="${state.slug === row.slug ? 'is-selected' : ''}" tabindex="0">
      <td class="radar-rank">${row.rank}</td>
      <td class="radar-protocol-cell"><strong>${escapeHtml(row.name)}</strong>${row.watchlist ? '<span class="radar-watch-badge">WATCHLIST</span>' : ''}<span class="seasoning-badge seasoning-${escapeHtml(row.seasoning_badge.toLowerCase())}">${escapeHtml(row.seasoning_badge)}</span><span class="radar-subline">${escapeHtml(row.category || 'Uncategorised')} · ${escapeHtml(row.chains.slice(0, 3).join(', '))}${row.chains.length > 3 ? '…' : ''}</span></td>
      <td class="radar-pin-cell"><button type="button" class="radar-pin-button${pinned ? ' is-pinned' : ''}" data-pin="${escapeHtml(row.slug)}" ${pinDisabled ? 'disabled' : ''} aria-pressed="${pinned}">${pinLabel}</button></td>
      <td class="radar-num">${dollars(row.tvl_usd)}</td>
      <td class="radar-num ${tone}">${percent(row.change_7d)}</td>
      <td><span class="tier-badge">${escapeHtml(row.momentum_tier)}</span></td>
      <td><span class="stability-badge">${escapeHtml(row.stability_band)}</span></td>
      <td class="radar-num">${row.age_days == null ? '—' : `${row.age_days.toLocaleString()}d`}</td>
      <td class="radar-num">${row.chains.length}</td>
      <td><span class="conviction-badge">${row.conviction}</span></td>
      <td><span class="farm-badge farm-${escapeHtml(row.farm_score_band.toLowerCase())}">${row.farm_score} · ${escapeHtml(row.farm_score_band)}</span></td>
      <td><span class="category-badge">${row.category_percentile}th pct</span></td>
      <td><span class="risk-badge risk-${escapeHtml(row.risk_rating.toLowerCase())}">${escapeHtml(row.risk_rating)}</span></td>
      <td class="radar-num">${dollars(row.implied_value_usd)}</td>
      <td class="radar-num">${dollars(row.risk_adjusted_value_usd)}</td>
      <td class="radar-num">${dollars(row.downside_adjusted_value_usd)}</td>
      <td class="radar-num">${dollars(row.value_per_farmed_usd)}</td>
      <td class="radar-num">${dollars(row.value_per_farm_hour_usd)}/h</td>
    </tr>`;
  }

  function pickCard(row, rankLabel, caption) {
    return `<button class="radar-pick" data-pick="${escapeHtml(row.slug)}">
      <span class="pick-rank">${rankLabel}</span>
      <strong>${escapeHtml(row.name)}</strong>
      <span>${escapeHtml(caption)}</span>
    </button>`;
  }

  function renderCompareTray() {
    const tray = element('compare-tray');
    if (!state.pins.length) {
      tray.classList.add('is-hidden');
      tray.innerHTML = '';
      return;
    }
    tray.classList.remove('is-hidden');
    const pinnedRows = state.pins.map(slug => bySlug.get(slug)).filter(Boolean);
    const cards = pinnedRows.map(row => `
      <article class="radar-compare-card">
        <div class="radar-compare-head">
          <strong>${escapeHtml(row.name)}</strong>
          <button type="button" class="radar-unpin" data-unpin="${escapeHtml(row.slug)}">Unpin ×</button>
        </div>
        <dl>
          <div><dt>Headline value</dt><dd>${dollars(row.implied_value_usd)}</dd></div>
          <div><dt>Downside value</dt><dd>${dollars(row.downside_adjusted_value_usd)}</dd></div>
          <div><dt>Farm Score</dt><dd>${row.farm_score} · ${escapeHtml(row.farm_score_band)}</dd></div>
          <div><dt>Conviction</dt><dd>${row.conviction}/100</dd></div>
          <div><dt>Risk rating</dt><dd>${escapeHtml(row.risk_rating)}</dd></div>
          <div><dt>Farm cost</dt><dd>${dollars(row.farm_cost_usd)}</dd></div>
          <div><dt>Farm hours</dt><dd>${row.farm_hours.toFixed(2)} h</dd></div>
        </dl>
        <button type="button" class="radar-compare-open" data-pick="${escapeHtml(row.slug)}">Open detail</button>
      </article>`).join('');
    tray.innerHTML = `
      <div class="radar-picks-heading">
        <div><p class="radar-kicker">Side by side · up to ${MAX_PINS} rows</p><h2>Compare tray</h2></div>
        <button type="button" class="radar-clear-pins" id="clear-pins">Clear all pins</button>
      </div>
      <div class="radar-compare-grid">${cards}</div>`;
    tray.querySelector('#clear-pins').onclick = () => {
      state.pins = [];
      writeRoute();
      renderBoard();
    };
    tray.querySelectorAll('[data-unpin]').forEach(button => {
      button.onclick = () => togglePin(button.dataset.unpin);
    });
    tray.querySelectorAll('[data-pick]').forEach(button => {
      button.onclick = () => openDetail(button.dataset.pick);
    });
  }

  function renderBoard() {
    const rows = filteredRows();
    const picks = [...board]
      .sort((a, b) => b.farm_score - a.farm_score || b.implied_value_usd - a.implied_value_usd || a.rank - b.rank)
      .slice(0, 5);
    const outsideTop20 = new Set(
      [...board]
        .sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.rank - b.rank)
        .slice(20)
        .map(row => row.slug),
    );
    const gems = [...board]
      .filter(row => outsideTop20.has(row.slug))
      .sort((a, b) => b.farm_score - a.farm_score || b.implied_value_usd - a.implied_value_usd || a.rank - b.rank)
      .slice(0, 5);
    const groups = new Map();
    for (const row of board) {
      const key = row.category || 'Uncategorised';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const bestPerCategory = [...groups]
      .map(([category, items]) => ({
        category,
        median: items.map(r => r.implied_value_usd).sort((a, b) => a - b)[Math.floor(items.length / 2)],
        row: [...items].sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.rank - b.rank)[0],
      }))
      .sort((a, b) => b.median - a.median || a.category.localeCompare(b.category))
      .slice(0, 5);

    element('result-count').textContent = `Showing ${rows.length} of ${board.length} protocols`;
    element('board-rows').innerHTML = rows.map(rowMarkup).join('');
    element('top-picks').innerHTML = picks
      .map((row, index) => pickCard(row, `0${index + 1}`, `Farm Score ${row.farm_score} · ${dollars(row.implied_value_usd)}`))
      .join('');
    element('category-picks').innerHTML = bestPerCategory
      .map((entry, index) => pickCard(entry.row, `0${index + 1}`, `${entry.category} · median ${dollars(entry.median)}`))
      .join('');
    element('gem-picks').innerHTML = gems
      .map((row, index) => pickCard(row, `0${index + 1}`, `Farm Score ${row.farm_score} · value rank #${row.rank}`))
      .join('');
    document.querySelectorAll('th button[data-sort]').forEach(button => {
      button.querySelector('i').textContent =
        button.dataset.sort === state.sort ? (state.direction === 1 ? '↑' : '↓') : '';
    });
    renderCompareTray();
    element('detail').classList.toggle('is-hidden', !state.slug);
    if (state.slug) renderDetail(bySlug.get(state.slug));
  }

  function openDetail(slug) {
    state.slug = slug;
    writeRoute();
    renderBoard();
  }

  function convictionBars(row) {
    const inputs = [
      ['Base evidence score', row.conviction_inputs.base, 100],
      ['Category standing', row.conviction_inputs.percentile_adjustment, 4],
      ['Risk adjustment', row.conviction_inputs.risk_adjustment, 7],
      ['Category breadth', row.conviction_inputs.breadth_adjustment, 4],
      ['Momentum quality', row.conviction_inputs.momentum_quality_adjustment, 4],
      ['Multiple confidence', row.conviction_inputs.confidence_adjustment, 3],
    ];
    return inputs.map(([label, value, cap]) => `
      <div class="radar-component">
        <span>${label}</span>
        <span class="radar-bar"><i style="width:${Math.min(100, 100 * Math.abs(value) / cap)}%"></i></span>
        <b>${value > 0 ? '+' : ''}${value}</b>
      </div>`).join('');
  }

  function downsideList(row) {
    const parts = row.downside_components;
    const rows = [
      ['Risk rating', row.risk_rating, parts.risk_discount],
      ['Stability band', row.stability_band, parts.stability_discount],
      ['Chain concentration', `${sharePercent(row.risk_inputs.chain_concentration)} on top chain`, parts.chain_discount],
      ['Multiple confidence', row.multiple_confidence, parts.confidence_discount],
    ];
    return rows.map(([label, detail, discount]) => `
      <div class="radar-downside-row">
        <span>${label}</span>
        <span>${escapeHtml(detail)}</span>
        <b>−${(100 * discount).toFixed(0)}%</b>
      </div>`).join('');
  }

  function renderDetail(row) {
    if (!row) {
      state.slug = '';
      writeRoute();
      element('detail').classList.add('is-hidden');
      return;
    }
    const categorySize = board.filter(x => (x.category || '') === (row.category || '')).length;
    const dispersionText = row.multiple_dispersion == null
      ? '— (too few comparables)'
      : `${Number(row.multiple_dispersion).toFixed(2)} (IQR ÷ median)`;
    const efficiency = Math.round(
      100 * Math.log1p(row.value_per_farm_hour_usd / 50000) / Math.log1p(100000000 / 50000),
    );
    element('detail').innerHTML = `
      <div class="radar-detail-head">
        <div>
          <h2>${escapeHtml(row.name)} ${row.watchlist ? '<span class="radar-watch-badge">WATCHLIST</span>' : ''}</h2>
          <div class="radar-detail-meta">Board #${row.rank} · category #${row.category_rank} of ${categorySize} · ${row.category_percentile}th percentile · ${escapeHtml(row.category || 'Uncategorised')} · ${escapeHtml(row.chains.join(', '))}</div>
        </div>
        <button class="radar-close-detail">Close ×</button>
      </div>
      <p class="radar-why-rank"><strong>Why this rank:</strong> ${escapeHtml(row.why_this_rank)}</p>
      <div class="radar-detail-grid">
        <div>
          <h3>Snapshot and valuation</h3>
          <div class="radar-detail-kpis">
            <div><span>TVL</span><b>${dollars(row.tvl_usd)}</b></div>
            <div><span>Raw 7-day change</span><b>${percent(row.change_7d)}</b></div>
            <div><span>Relative 7-day change</span><b>${percent(row.relative_change_7d)}</b></div>
            <div><span>Momentum tier</span><b>${escapeHtml(row.momentum_tier)}</b></div>
            <div><span>Momentum quality</span><b>${escapeHtml(row.momentum_quality)}</b></div>
            <div><span>Category heat</span><b>${escapeHtml(row.category_heat_band)}</b></div>
            <div><span>Category breadth</span><b>${row.category_positive_share == null ? '—' : `${(100 * row.category_positive_share).toFixed(1)}% positive`}</b></div>
            <div><span>Category multiple</span><b>${row.category_multiple.toFixed(4)}×</b></div>
            <div><span>Multiple confidence</span><b>${escapeHtml(row.multiple_confidence)} · dispersion ${dispersionText}</b></div>
            <div><span>Category comparables</span><b>${row.comparable_count}</b></div>
            <div><span>Seasoning</span><b>${escapeHtml(row.seasoning_badge)} · ${row.seasoning_multiplier.toFixed(4)}×</b></div>
            <div><span>Stability</span><b>${escapeHtml(row.stability_band)} · ${row.stability_factor.toFixed(2)}×</b></div>
            <div><span>Concentration</span><b>${escapeHtml(row.concentration_label)}</b></div>
            <div><span>Listing date</span><b>${escapeHtml(row.listed_at || 'Unrecorded')}</b></div>
            <div><span>Token record</span><b>Record shows none</b></div>
            <div><span>Winsorized</span><b>${row.winsorized ? 'Yes · clipped' : 'No · unchanged'}</b></div>
          </div>
          <p class="radar-detail-meta">Momentum read together: raw change ${percent(row.change_7d)}, relative change ${percent(row.relative_change_7d)}, quality ${escapeHtml(row.momentum_quality)} (tier ${escapeHtml(row.momentum_tier)}). Quality multiplier ${row.momentum_quality_multiplier.toFixed(4)}× — a Surging row keeps only part of the momentum reward.</p>
          <h3>Implied value calculation</h3>
          <div class="radar-equation">${dollars(row.tvl_usd)} × ${row.category_multiple.toFixed(4)} category × ${row.momentum_multiplier.toFixed(4)} momentum × ${row.seasoning_multiplier.toFixed(4)} seasoning × ${row.breadth_multiplier.toFixed(4)} breadth × ${row.category_heat_multiplier.toFixed(4)} heat × ${row.chain_multiplier.toFixed(4)} chain quality = <strong>${dollars(row.implied_value_usd)}</strong><br>Risk adjusted (stability ${row.stability_factor.toFixed(2)}×): ${dollars(row.risk_adjusted_value_usd)}<br>Downside adjusted (${(100 * row.downside_discount).toFixed(0)}% combined discount): ${dollars(row.downside_adjusted_value_usd)}<br>Farm estimate: ${dollars(row.farm_cost_usd)} · ${row.farm_hours.toFixed(2)} h · ${dollars(row.value_per_farm_hour_usd)}/h</div>
          <h3>Downside discount, part by part</h3>
          <div class="radar-downside">${downsideList(row)}
            <div class="radar-downside-row radar-downside-total"><span>Combined (capped)</span><span></span><b>−${(100 * row.downside_discount).toFixed(0)}%</b></div>
          </div>
          <p class="radar-detail-meta">Each line is one named discount inside the downside value, so the total can be rebuilt by hand: headline value less the combined discount.</p>
        </div>
        <div>
          <h3>Conviction · ${row.conviction}/100</h3>
          <div class="radar-components">${convictionBars(row)}</div>
          <p class="radar-detail-meta">Category percentile, category positive breadth, momentum quality and multiple confidence adjust the base evidence score; risk applies the final adjustment.</p>
          <h3>Farm Score · ${row.farm_score}/100 · ${escapeHtml(row.farm_score_band)}</h3>
          <div class="radar-equation">Conviction ${row.conviction} × 58% + effort efficiency ${efficiency} × 42% = <strong>${row.farm_score}</strong></div>
          <h3>Risk rating · ${escapeHtml(row.risk_rating)}</h3>
          <div class="radar-equation">Conviction ${row.risk_inputs.conviction} · clipped ${row.risk_inputs.winsorized ? 'yes' : 'no'} · chain concentration ${(100 * row.risk_inputs.chain_concentration).toFixed(1)}% · stability ${escapeHtml(row.risk_inputs.stability_band)}</div>
        </div>
      </div>
      <div class="radar-farm"><h3>Farm plan</h3><ol>${row.farm_steps.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol></div>`;
    element('detail').querySelector('.radar-close-detail').onclick = () => {
      state.slug = '';
      writeRoute();
      renderBoard();
    };
  }

  function renderLive() {
    element('live-rows').innerHTML = live.map(row => `
      <tr>
        <td><strong>${escapeHtml(row.name)}</strong><span class="radar-subline">${escapeHtml(row.symbol || '')} · ${escapeHtml(row.slug)}</span></td>
        <td>${escapeHtml(row.category || 'Uncategorised')}</td>
        <td>${escapeHtml((row.chains || []).join(', '))}</td>
        <td class="radar-num">${dollars(row.tvl_usd)}</td>
        <td class="radar-num">${dollars(row.mcap_usd)}</td>
      </tr>`).join('');
  }

  function bindEvents() {
    element('search').oninput = event => {
      state.query = event.target.value;
      writeRoute();
      renderBoard();
    };
    element('category').onchange = event => {
      state.category = event.target.value;
      writeRoute();
      renderBoard();
    };
    element('chain').onchange = event => {
      state.chain = event.target.value;
      writeRoute();
      renderBoard();
    };
    element('risk-filter').onchange = event => {
      state.risk = event.target.value;
      writeRoute();
      renderBoard();
    };
    element('seasoning-filter').onchange = event => {
      state.seasoning = event.target.value;
      writeRoute();
      renderBoard();
    };
    element('watchlist').onchange = event => {
      state.watch = event.target.checked;
      writeRoute();
      renderBoard();
    };
    document.querySelectorAll('.radar-tab').forEach(button => {
      button.onclick = () => {
        state.tab = button.dataset.tab;
        writeRoute();
        syncControls();
      };
    });
    document.querySelectorAll('th button[data-sort]').forEach(button => {
      button.onclick = () => {
        if (state.sort === button.dataset.sort) {
          state.direction *= -1;
        } else {
          state.sort = button.dataset.sort;
          state.direction = button.dataset.sort === 'rank' ? 1 : -1;
        }
        renderBoard();
      };
    });
    element('board-rows').onclick = event => {
      const pinButton = event.target.closest('[data-pin]');
      if (pinButton) {
        event.stopPropagation();
        togglePin(pinButton.dataset.pin);
        return;
      }
      const tableRow = event.target.closest('tr[data-slug]');
      if (tableRow) openDetail(tableRow.dataset.slug);
    };
    element('board-rows').onkeydown = event => {
      const tableRow = event.target.closest('tr[data-slug]');
      if (tableRow && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        openDetail(tableRow.dataset.slug);
      }
    };
    for (const id of ['top-picks', 'category-picks', 'gem-picks']) {
      element(id).onclick = event => {
        const button = event.target.closest('[data-pick]');
        if (button) openDetail(button.dataset.pick);
      };
    }
    addEventListener('hashchange', () => {
      readRoute();
      syncControls();
      renderBoard();
    });
  }

  initialise();
})();
