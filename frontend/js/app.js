import { AuthApi, GamesApi, SessionsApi, checkHealth, getToken, setToken, ApiError } from './api.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

let currentUser = null;
let authMode = 'login';
let gamesCache = [];
let sessionsCache = [];

const state = {
  view: 'games',
  gPage: 1,
  sPage: 1,
};

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function showToast(message, type = 'success') {
  const stack = $('#toast-stack');
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function showFeedback(elId, message) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (!message) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false;
  el.textContent = message;
}

function errorMessage(err) {
  if (err instanceof ApiError) {
    if (err.details && err.details.length) return `${err.message}: ${err.details.join('; ')}`;
    return err.message;
  }
  return err?.message || 'Something went wrong.';
}

// ---------- URL query persistence ----------
function syncUrl() {
  const p = new URLSearchParams();
  p.set('view', state.view);

  const gSearch = $('#games-search').value.trim();
  const gPlayers = $('#games-players-filter').value;
  const gComp = $('#games-complexity-filter').value;
  const gOwner = $('#games-owner-filter').value.trim();
  const gSort = $('#games-sort').value;
  const gMine = $('#games-mine-filter').checked;

  if (gSearch) p.set('g_q', gSearch);
  if (gPlayers) p.set('g_players', gPlayers);
  if (gComp) p.set('g_comp', gComp);
  if (gOwner) p.set('g_owner', gOwner);
  if (gSort && gSort !== 'id:asc') p.set('g_sort', gSort);
  if (gMine) p.set('g_mine', 'true');
  if (state.gPage > 1) p.set('g_page', String(state.gPage));

  const sSearch = $('#sessions-search').value.trim();
  const sStatus = $('#sessions-status-filter').value;
  const sGame = $('#sessions-game-filter').value;
  const sHost = $('#sessions-host-filter').value.trim();
  const sSort = $('#sessions-sort').value;
  const sMine = $('#sessions-mine-filter').checked;

  if (sSearch) p.set('s_q', sSearch);
  if (sStatus) p.set('s_status', sStatus);
  if (sGame) p.set('s_game', sGame);
  if (sHost) p.set('s_host', sHost);
  if (sSort && sSort !== 'scheduled_at:asc') p.set('s_sort', sSort);
  if (sMine) p.set('s_mine', 'true');
  if (state.sPage > 1) p.set('s_page', String(state.sPage));

  history.replaceState(null, '', `?${p.toString()}`);
}

function restoreFromUrl() {
  const p = new URLSearchParams(window.location.search);
  state.view = p.get('view') === 'sessions' ? 'sessions' : 'games';

  $('#games-search').value = p.get('g_q') || '';
  $('#games-players-filter').value = p.get('g_players') || '';
  $('#games-complexity-filter').value = p.get('g_comp') || '';
  $('#games-owner-filter').value = p.get('g_owner') || '';
  $('#games-sort').value = p.get('g_sort') || 'id:asc';
  $('#games-mine-filter').checked = p.get('g_mine') === 'true';
  state.gPage = Math.max(1, Number(p.get('g_page')) || 1);

  $('#sessions-search').value = p.get('s_q') || '';
  $('#sessions-status-filter').value = p.get('s_status') || '';
  $('#sessions-host-filter').value = p.get('s_host') || '';
  $('#sessions-sort').value = p.get('s_sort') || 'scheduled_at:asc';
  $('#sessions-mine-filter').checked = p.get('s_mine') === 'true';
  state.sPage = Math.max(1, Number(p.get('s_page')) || 1);
  return p.get('s_game') || '';
}

// ---------- connection status ----------
async function pollConnection() {
  const el = $('#connection-status');
  try {
    await checkHealth();
    el.classList.remove('is-down');
    el.classList.add('is-ok');
    el.querySelector('.label').textContent = 'API online';
  } catch {
    el.classList.remove('is-ok');
    el.classList.add('is-down');
    el.querySelector('.label').textContent = 'API offline';
  }
}

// ---------- auth UI ----------
function updateAuthUI() {
  const loggedIn = Boolean(currentUser);
  $('#auth-bar').hidden = loggedIn;
  $('#user-bar').hidden = !loggedIn;
  $('#btn-add-game').hidden = !loggedIn;
  $('#btn-add-session').hidden = !loggedIn;
  $('#games-mine-wrap').hidden = !loggedIn;
  $('#sessions-mine-wrap').hidden = !loggedIn;

  if (loggedIn) {
    $('#current-username').textContent = currentUser.username;
    $('#hero-kicker').textContent = `signed in as ${currentUser.username} · full access`;
    $('#games-empty-sub').textContent = 'Try clearing your filters or add a new game to the shelf.';
    $('#sessions-empty-sub').textContent = 'Schedule a game night once you have a game on the shelf.';
  } else {
    $('#hero-kicker').textContent = 'guest mode · browsing public shelf';
    $('#games-empty-sub').textContent = 'Sign up or log in to add games to your shelf.';
    $('#sessions-empty-sub').textContent = 'Log in to schedule a game night or RSVP.';
  }
}

function openAuthModal(mode = 'login') {
  authMode = mode;
  $('#auth-form').reset();
  showFeedback('auth-form-error', null);
  const isSignup = mode === 'signup';
  $('#auth-modal-title').textContent = isSignup ? 'Create an account' : 'Log in';
  $('#auth-username-field').hidden = !isSignup;
  $('#auth-password-hint').textContent = isSignup ? 'min 8 characters' : '';
  $('#auth-form-submit').textContent = isSignup ? 'Sign up' : 'Log in';
  $('#auth-switch-mode').textContent = isSignup ? 'Already have an account? Log in' : 'Need an account? Sign up';
  $('#auth-modal').hidden = false;
  (isSignup ? $('#auth-username') : $('#auth-email')).focus();
}

function initAuth() {
  $('#btn-open-login').addEventListener('click', () => openAuthModal('login'));
  $('#btn-open-signup').addEventListener('click', () => openAuthModal('signup'));
  $('#auth-modal-close').addEventListener('click', () => { $('#auth-modal').hidden = true; });
  $('#auth-switch-mode').addEventListener('click', () => openAuthModal(authMode === 'login' ? 'signup' : 'login'));

  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    showFeedback('auth-form-error', null);
    const submit = $('#auth-form-submit');
    submit.disabled = true;
    try {
      const email = $('#auth-email').value.trim();
      const password = $('#auth-password').value;
      const res = authMode === 'signup'
        ? await AuthApi.signup({ username: $('#auth-username').value.trim(), email, password })
        : await AuthApi.login({ email, password });

      setToken(res.token);
      currentUser = res.user;
      $('#auth-modal').hidden = true;
      updateAuthUI();
      showToast(authMode === 'signup' ? `Welcome, ${currentUser.username}!` : `Welcome back, ${currentUser.username}!`);
      await Promise.all([loadGames(), loadSessions(), refreshStats()]);
    } catch (err) {
      showFeedback('auth-form-error', errorMessage(err));
    } finally {
      submit.disabled = false;
    }
  });

  $('#btn-logout').addEventListener('click', async () => {
    try { await AuthApi.logout(); } catch { /* ignore */ }
    setToken(null);
    currentUser = null;
    $('#games-mine-filter').checked = false;
    $('#sessions-mine-filter').checked = false;
    updateAuthUI();
    showToast('Logged out.');
    await Promise.all([loadGames(), loadSessions(), refreshStats()]);
  });

  $('#btn-open-profile').addEventListener('click', () => {
    if (!currentUser) return;
    showFeedback('profile-form-error', null);
    $('#profile-email').value = currentUser.email;
    $('#profile-username').value = currentUser.username;
    $('#profile-modal').hidden = false;
  });
  $('#profile-modal-close').addEventListener('click', () => { $('#profile-modal').hidden = true; });
  $('#profile-form-cancel').addEventListener('click', () => { $('#profile-modal').hidden = true; });
  $('#profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await AuthApi.updateMe({ username: $('#profile-username').value.trim() });
      setToken(res.token);
      currentUser = res.user;
      $('#profile-modal').hidden = true;
      updateAuthUI();
      showToast('Profile updated.');
    } catch (err) {
      showFeedback('profile-form-error', errorMessage(err));
    }
  });
}

// ---------- tabs ----------
function activateTab(tab) {
  state.view = tab;
  const games = tab === 'games';
  $('#tab-games').classList.toggle('is-active', games);
  $('#tab-sessions').classList.toggle('is-active', !games);
  $('#tab-games').setAttribute('aria-selected', String(games));
  $('#tab-sessions').setAttribute('aria-selected', String(!games));
  $('#view-games').classList.toggle('is-active', games);
  $('#view-sessions').classList.toggle('is-active', !games);
  $('#hero-heading').textContent = games
    ? 'What are we playing tonight?'
    : 'Who’s coming, and when?';
  syncUrl();
  if (!games) refreshSessionGameOptions();
}

function initTabs() {
  $('#tab-games').addEventListener('click', () => activateTab('games'));
  $('#tab-sessions').addEventListener('click', () => activateTab('sessions'));
}

// ---------- stats ----------
async function refreshStats() {
  try {
    const [gamesRes, sessionsRes] = await Promise.all([
      GamesApi.list({ limit: 50 }),
      SessionsApi.list({ limit: 50 }),
    ]);
    const sessions = sessionsRes.data || [];
    $('#stat-games').textContent = gamesRes.pagination?.total ?? (gamesRes.data || []).length;
    const now = Date.now();
    const upcoming = sessions.filter((s) => s.status === 'planned' && new Date(s.scheduled_at).getTime() >= now).length;
    $('#stat-upcoming').textContent = upcoming;
    const startOfMonth = new Date(); startOfMonth.setDate(1); startOfMonth.setHours(0, 0, 0, 0);
    const completed = sessions.filter((s) => s.status === 'completed' && new Date(s.scheduled_at) >= startOfMonth).length;
    $('#stat-completed').textContent = completed;
  } catch {
    // non-critical
  }
}

// =================================================================
// GAMES
// =================================================================
function complexityDots(level) {
  return Array.from({ length: 5 }, (_, i) =>
    `<i class="${i < level ? 'is-filled' : ''}"></i>`).join('');
}

function spineColorFor(level) {
  const shades = ['#F6D98A', '#EBC35F', '#E8B339', '#C8911F', '#9A6E18'];
  return shades[Math.min(Math.max(level, 1), 5) - 1];
}

function canEditGame(game) {
  return Boolean(currentUser && (game.created_by === currentUser.id || currentUser.role === 'admin'));
}

function renderGames(games, pagination) {
  const grid = $('#games-grid');
  const empty = $('#games-empty');
  const pager = $('#games-pagination');

  if (!games.length) {
    grid.innerHTML = '';
    empty.hidden = false;
    pager.hidden = true;
    return;
  }
  empty.hidden = true;
  grid.innerHTML = games.map((g) => `
    <article class="game-card" style="--spine:${spineColorFor(g.complexity)}" data-id="${g.id}">
      <div class="game-card__head">
        <h3 class="game-card__name">${escapeHtml(g.name)}</h3>
        <div class="game-card__complexity" title="Complexity ${g.complexity} / 5">${complexityDots(g.complexity)}</div>
      </div>
      <div class="game-card__meta">
        <span class="chip">${g.min_players}–${g.max_players} players</span>
        <span class="chip">${g.play_time_minutes} min</span>
        ${g.is_public === false ? '<span class="chip chip--private">private</span>' : ''}
      </div>
      ${g.owner ? `<p class="game-card__owner">Owned by ${escapeHtml(g.owner)}</p>` : '<p class="game-card__owner">&nbsp;</p>'}
      ${canEditGame(g) ? `
      <div class="game-card__actions">
        <button class="btn btn--ghost" data-action="edit-game" data-id="${g.id}">Edit</button>
        <button class="btn btn--ghost" data-action="delete-game" data-id="${g.id}">Delete</button>
      </div>` : ''}
    </article>
  `).join('');

  if (pagination && pagination.totalPages > 1) {
    pager.hidden = false;
    $('#games-page-info').textContent = `Page ${pagination.page} of ${pagination.totalPages}`;
    $('#games-prev-page').disabled = pagination.page <= 1;
    $('#games-next-page').disabled = pagination.page >= pagination.totalPages;
  } else {
    pager.hidden = true;
  }
}

async function loadGames() {
  const [sort, order] = ($('#games-sort').value || 'id:asc').split(':');
  const filters = {
    search: $('#games-search').value.trim(),
    players: $('#games-players-filter').value,
    complexity: $('#games-complexity-filter').value,
    owner: $('#games-owner-filter').value.trim(),
    mine: currentUser && $('#games-mine-filter').checked ? 'true' : '',
    sort,
    order,
    page: state.gPage,
    limit: 9,
  };
  syncUrl();
  try {
    showFeedback('games-feedback', null);
    const res = await GamesApi.list(filters);
    gamesCache = res.data || [];
    renderGames(gamesCache, res.pagination);
  } catch (err) {
    showFeedback('games-feedback', errorMessage(err));
    renderGames([], null);
  }
}

function openGameModal(game) {
  if (!currentUser) return openAuthModal('login');
  const form = $('#game-form');
  form.reset();
  showFeedback('game-form-error', null);
  $('#game-modal-title').textContent = game ? 'Edit game' : 'Add a game';
  $('#game-id').value = game?.id ?? '';
  $('#game-name').value = game?.name ?? '';
  $('#game-min-players').value = game?.min_players ?? '';
  $('#game-max-players').value = game?.max_players ?? '';
  $('#game-play-time').value = game?.play_time_minutes ?? '';
  $('#game-complexity').value = game?.complexity ?? 2;
  $('#complexity-readout').textContent = `${game?.complexity ?? 2} / 5`;
  $('#game-owner').value = game?.owner ?? currentUser.username;
  $('#game-is-public').checked = game ? game.is_public !== false : true;
  $('#game-modal').hidden = false;
  $('#game-name').focus();
}

function initGames() {
  $('#btn-add-game').addEventListener('click', () => openGameModal(null));
  $('#game-modal-close').addEventListener('click', () => { $('#game-modal').hidden = true; });
  $('#game-form-cancel').addEventListener('click', () => { $('#game-modal').hidden = true; });
  $('#game-complexity').addEventListener('input', (e) => {
    $('#complexity-readout').textContent = `${e.target.value} / 5`;
  });

  $('#game-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#game-id').value;
    const payload = {
      name: $('#game-name').value.trim(),
      min_players: Number($('#game-min-players').value),
      max_players: Number($('#game-max-players').value),
      play_time_minutes: Number($('#game-play-time').value),
      complexity: Number($('#game-complexity').value),
      owner: $('#game-owner').value.trim() || null,
      is_public: $('#game-is-public').checked,
    };
    const btn = $('#game-form-submit');
    btn.disabled = true;
    try {
      showFeedback('game-form-error', null);
      if (id) {
        await GamesApi.update(id, payload);
        showToast(`Saved changes to ${payload.name}.`);
      } else {
        await GamesApi.create(payload);
        showToast(`Added ${payload.name} to the shelf.`);
      }
      $('#game-modal').hidden = true;
      await Promise.all([loadGames(), refreshSessionGameOptions(), refreshStats()]);
    } catch (err) {
      showFeedback('game-form-error', errorMessage(err));
    } finally {
      btn.disabled = false;
    }
  });

  let debounce;
  const resetAndLoad = () => { clearTimeout(debounce); state.gPage = 1; debounce = setTimeout(loadGames, 200); };
  $('#games-search').addEventListener('input', resetAndLoad);
  $('#games-players-filter').addEventListener('input', resetAndLoad);
  $('#games-owner-filter').addEventListener('input', resetAndLoad);
  $('#games-complexity-filter').addEventListener('change', resetAndLoad);
  $('#games-sort').addEventListener('change', resetAndLoad);
  $('#games-mine-filter').addEventListener('change', resetAndLoad);

  $('#games-filter-clear').addEventListener('click', () => {
    $('#games-search').value = '';
    $('#games-players-filter').value = '';
    $('#games-complexity-filter').value = '';
    $('#games-owner-filter').value = '';
    $('#games-sort').value = 'id:asc';
    $('#games-mine-filter').checked = false;
    state.gPage = 1;
    loadGames();
  });

  $('#games-prev-page').addEventListener('click', () => { if (state.gPage > 1) { state.gPage -= 1; loadGames(); } });
  $('#games-next-page').addEventListener('click', () => { state.gPage += 1; loadGames(); });

  $('#games-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    const game = gamesCache.find((g) => String(g.id) === id);
    if (!game) return;
    if (btn.dataset.action === 'edit-game') openGameModal(game);
    if (btn.dataset.action === 'delete-game') {
      confirmAction(
        `Delete "${game.name}"?`,
        'Games used by an existing session cannot be deleted until those sessions are removed.',
        async () => {
          try {
            await GamesApi.remove(id);
            showToast(`Deleted ${game.name}.`);
            await Promise.all([loadGames(), refreshStats()]);
          } catch (err) {
            showToast(errorMessage(err), 'error');
          }
        }
      );
    }
  });
}

// =================================================================
// SESSIONS & RSVPs
// =================================================================
function formatDateParts(iso) {
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString(undefined, { day: '2-digit' }),
    month: d.toLocaleDateString(undefined, { month: 'short' }),
    time: d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
  };
}

function canEditSession(s) {
  return Boolean(currentUser && (s.host_id === currentUser.id || currentUser.role === 'admin'));
}

function renderSessions(sessions, pagination) {
  const list = $('#sessions-list');
  const empty = $('#sessions-empty');
  const pager = $('#sessions-pagination');

  if (!sessions.length) {
    list.innerHTML = '';
    empty.hidden = false;
    pager.hidden = true;
    return;
  }
  empty.hidden = true;
  list.innerHTML = sessions.map((s) => {
    const { day, month, time } = formatDateParts(s.scheduled_at);
    const rsvpControls = currentUser && s.status === 'planned' ? `
      <div class="rsvp-row">
        <span class="rsvp-count">${s.rsvp_count ?? 0}${s.max_attendees ? ` / ${s.max_attendees}` : ''} going</span>
        <button class="btn btn--ghost btn--rsvp ${s.my_rsvp === 'going' ? 'is-selected' : ''}" data-action="rsvp" data-status="going" data-id="${s.id}">Going</button>
        <button class="btn btn--ghost btn--rsvp ${s.my_rsvp === 'maybe' ? 'is-selected' : ''}" data-action="rsvp" data-status="maybe" data-id="${s.id}">Maybe</button>
        ${s.my_rsvp ? `<button class="btn btn--ghost" data-action="unrsvp" data-id="${s.id}">Cancel RSVP</button>` : ''}
      </div>` : `<div class="rsvp-row"><span class="rsvp-count">${s.rsvp_count ?? 0}${s.max_attendees ? ` / ${s.max_attendees}` : ''} going</span></div>`;

    return `
    <li class="ticket ${s.status === 'cancelled' ? 'ticket--cancelled' : ''}" data-id="${s.id}">
      <div class="ticket__date">
        <span class="day">${day}</span>
        <span class="month">${month}</span>
        <span class="time">${time}</span>
      </div>
      <div class="ticket__body">
        <h3 class="ticket__title">${escapeHtml(s.title)}</h3>
        <p class="ticket__game">${escapeHtml(s.game_name)}</p>
        <div class="ticket__meta">
          <span>${escapeHtml(s.location)}</span>
          <span>hosted by ${escapeHtml(s.host)}</span>
          ${s.max_attendees ? `<span>up to ${s.max_attendees}</span>` : ''}
        </div>
        ${s.notes ? `<p class="ticket__notes">${escapeHtml(s.notes)}</p>` : ''}
        ${rsvpControls}
      </div>
      <div class="ticket__side">
        <span class="badge badge--${s.status}">${s.status}</span>
        ${canEditSession(s) ? `
        <div class="ticket__actions">
          <button class="btn btn--ghost" data-action="edit-session" data-id="${s.id}">Edit</button>
          <button class="btn btn--ghost" data-action="delete-session" data-id="${s.id}">Delete</button>
        </div>` : ''}
      </div>
    </li>`;
  }).join('');

  if (pagination && pagination.totalPages > 1) {
    pager.hidden = false;
    $('#sessions-page-info').textContent = `Page ${pagination.page} of ${pagination.totalPages}`;
    $('#sessions-prev-page').disabled = pagination.page <= 1;
    $('#sessions-next-page').disabled = pagination.page >= pagination.totalPages;
  } else {
    pager.hidden = true;
  }
}

async function loadSessions() {
  const [sort, order] = ($('#sessions-sort').value || 'scheduled_at:asc').split(':');
  const filters = {
    search: $('#sessions-search').value.trim(),
    status: $('#sessions-status-filter').value,
    game_id: $('#sessions-game-filter').value,
    host: $('#sessions-host-filter').value.trim(),
    mine: currentUser && $('#sessions-mine-filter').checked ? 'true' : '',
    sort,
    order,
    page: state.sPage,
    limit: 8,
  };
  syncUrl();
  try {
    showFeedback('sessions-feedback', null);
    const res = await SessionsApi.list(filters);
    sessionsCache = res.data || [];
    renderSessions(sessionsCache, res.pagination);
  } catch (err) {
    showFeedback('sessions-feedback', errorMessage(err));
    renderSessions([], null);
  }
}

async function refreshSessionGameOptions(presetGameId = '') {
  try {
    const res = await GamesApi.list({ limit: 50 });
    const allGames = res.data || [];
    const filterSelect = $('#sessions-game-filter');
    const current = presetGameId || filterSelect.value;
    filterSelect.innerHTML = '<option value="">Any game</option>' +
      allGames.map((g) => `<option value="${g.id}">${escapeHtml(g.name)}</option>`).join('');
    filterSelect.value = current;

    const formSelect = $('#session-game');
    const currentForm = formSelect.value;
    formSelect.innerHTML = allGames.map((g) => `<option value="${g.id}">${escapeHtml(g.name)}</option>`).join('');
    if (currentForm) formSelect.value = currentForm;
  } catch {
    // ignore
  }
}

function toDatetimeLocalValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function openSessionModal(session) {
  if (!currentUser) return openAuthModal('login');
  await refreshSessionGameOptions();
  const form = $('#session-form');
  form.reset();
  showFeedback('session-form-error', null);
  $('#session-modal-title').textContent = session ? 'Edit session' : 'Schedule a session';
  $('#session-id').value = session?.id ?? '';
  $('#session-title').value = session?.title ?? '';
  if (session?.game_id) $('#session-game').value = session.game_id;
  $('#session-datetime').value = toDatetimeLocalValue(session?.scheduled_at) || '';
  $('#session-max-attendees').value = session?.max_attendees ?? '';
  $('#session-location').value = session?.location ?? '';
  $('#session-host').value = session?.host ?? currentUser.username;
  $('#session-status').value = session?.status ?? 'planned';
  $('#session-notes').value = session?.notes ?? '';
  $('#session-modal').hidden = false;
  $('#session-title').focus();
}

function initSessions() {
  $('#btn-add-session').addEventListener('click', () => openSessionModal(null));
  $('#session-modal-close').addEventListener('click', () => { $('#session-modal').hidden = true; });
  $('#session-form-cancel').addEventListener('click', () => { $('#session-modal').hidden = true; });

  $('#session-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#session-id').value;
    const dt = $('#session-datetime').value;
    const payload = {
      title: $('#session-title').value.trim(),
      game_id: Number($('#session-game').value),
      scheduled_at: dt ? new Date(dt).toISOString() : '',
      location: $('#session-location').value.trim(),
      host: $('#session-host').value.trim() || currentUser?.username || '',
      max_attendees: $('#session-max-attendees').value ? Number($('#session-max-attendees').value) : null,
      status: $('#session-status').value,
      notes: $('#session-notes').value.trim() || null,
    };
    const btn = $('#session-form-submit');
    btn.disabled = true;
    try {
      showFeedback('session-form-error', null);
      if (id) {
        await SessionsApi.update(id, payload);
        showToast(`Updated "${payload.title}".`);
      } else {
        await SessionsApi.create(payload);
        showToast(`Scheduled "${payload.title}".`);
      }
      $('#session-modal').hidden = true;
      await Promise.all([loadSessions(), refreshStats()]);
    } catch (err) {
      showFeedback('session-form-error', errorMessage(err));
    } finally {
      btn.disabled = false;
    }
  });

  let debounce;
  const resetAndLoad = () => { clearTimeout(debounce); state.sPage = 1; debounce = setTimeout(loadSessions, 200); };
  $('#sessions-search').addEventListener('input', resetAndLoad);
  $('#sessions-host-filter').addEventListener('input', resetAndLoad);
  $('#sessions-status-filter').addEventListener('change', resetAndLoad);
  $('#sessions-game-filter').addEventListener('change', resetAndLoad);
  $('#sessions-sort').addEventListener('change', resetAndLoad);
  $('#sessions-mine-filter').addEventListener('change', resetAndLoad);

  $('#sessions-filter-clear').addEventListener('click', () => {
    $('#sessions-search').value = '';
    $('#sessions-status-filter').value = '';
    $('#sessions-game-filter').value = '';
    $('#sessions-host-filter').value = '';
    $('#sessions-sort').value = 'scheduled_at:asc';
    $('#sessions-mine-filter').checked = false;
    state.sPage = 1;
    loadSessions();
  });

  $('#sessions-prev-page').addEventListener('click', () => { if (state.sPage > 1) { state.sPage -= 1; loadSessions(); } });
  $('#sessions-next-page').addEventListener('click', () => { state.sPage += 1; loadSessions(); });

  $('#sessions-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    const session = sessionsCache.find((s) => String(s.id) === id);
    if (!session) return;

    if (btn.dataset.action === 'edit-session') return openSessionModal(session);
    if (btn.dataset.action === 'delete-session') {
      return confirmAction(
        `Delete "${session.title}"?`,
        'This removes the session and all RSVPs from the calendar.',
        async () => {
          try {
            await SessionsApi.remove(id);
            showToast(`Deleted "${session.title}".`);
            await Promise.all([loadSessions(), refreshStats()]);
          } catch (err) {
            showToast(errorMessage(err), 'error');
          }
        }
      );
    }
    if (btn.dataset.action === 'rsvp') {
      try {
        await SessionsApi.setRsvp(id, btn.dataset.status);
        showToast(`RSVP saved: ${btn.dataset.status}`);
        await loadSessions();
      } catch (err) {
        showToast(errorMessage(err), 'error');
      }
    }
    if (btn.dataset.action === 'unrsvp') {
      try {
        await SessionsApi.removeRsvp(id);
        showToast('RSVP removed.');
        await loadSessions();
      } catch (err) {
        showToast(errorMessage(err), 'error');
      }
    }
  });
}

// ---------- confirm dialog ----------
let pendingConfirm = null;
function confirmAction(title, body, onConfirm) {
  $('#confirm-title').textContent = title;
  $('#confirm-body').textContent = body;
  pendingConfirm = onConfirm;
  $('#confirm-modal').hidden = false;
}
function initConfirm() {
  $('#confirm-cancel').addEventListener('click', () => { $('#confirm-modal').hidden = true; pendingConfirm = null; });
  $('#confirm-ok').addEventListener('click', async () => {
    const fn = pendingConfirm;
    $('#confirm-modal').hidden = true;
    pendingConfirm = null;
    if (fn) await fn();
  });
}

function initOverlayDismiss() {
  $$('.modal-overlay').forEach((overlay) => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.hidden = true;
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') $$('.modal-overlay').forEach((o) => { o.hidden = true; });
  });
}

// ---------- boot ----------
async function init() {
  initAuth();
  initTabs();
  initGames();
  initSessions();
  initConfirm();
  initOverlayDismiss();

  const presetGameId = restoreFromUrl();

  if (getToken()) {
    try {
      const res = await AuthApi.me();
      currentUser = res.user;
    } catch {
      setToken(null);
      currentUser = null;
    }
  }
  updateAuthUI();
  activateTab(state.view);

  pollConnection();
  setInterval(pollConnection, 15000);

  await refreshSessionGameOptions(presetGameId);
  await Promise.all([loadGames(), loadSessions(), refreshStats()]);
}

document.addEventListener('DOMContentLoaded', init);
