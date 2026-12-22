export const ADMIN_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex, nofollow" />
    <title>Blockthem Admin</title>
    <style>
      :root {
        --bg: #fdf2dc;
        --surface: #fffdf7;
        --border: #e5cea8;
        --ink: #3c2618;
        --muted: #84654e;
        --accent: #1fb6c4;
        --accent-dark: #117f8a;
        --coral: #ff6b57;
        --green: #2bc26f;
        --bad: #d9433a;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
        background: radial-gradient(circle at 50% -10%, #fffaf0 0%, var(--bg) 60%, #f5dfc0 100%);
        color: var(--ink);
        min-height: 100dvh;
      }
      .wrap {
        max-width: 980px;
        margin: 0 auto;
        padding: 20px 16px 40px;
      }
      .login-shell {
        min-height: 100dvh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .card {
        background: var(--surface);
        border: 2px solid var(--border);
        border-radius: 20px;
        padding: 20px;
        box-shadow: 0 6px 0 #d8c09c, 0 14px 30px rgba(84, 48, 18, 0.12);
      }
      .login-card {
        width: 100%;
        max-width: 360px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      h1 {
        margin: 0;
        font-size: 1.45rem;
        letter-spacing: -0.02em;
      }
      h2 {
        margin: 0 0 12px;
        font-size: 1.05rem;
      }
      .sub {
        margin: 0;
        font-size: 0.85rem;
        color: var(--muted);
      }
      label {
        display: flex;
        flex-direction: column;
        gap: 5px;
        font-size: 0.82rem;
        font-weight: 700;
        color: var(--muted);
      }
      input {
        padding: 10px 12px;
        border-radius: 12px;
        border: 2px solid var(--border);
        font-size: 0.95rem;
        background: #fff;
        color: var(--ink);
      }
      input:focus {
        outline: none;
        border-color: var(--accent);
      }
      .btn {
        border: 2px solid var(--accent-dark);
        background: linear-gradient(180deg, #43d3e0 0%, var(--accent) 100%);
        color: #fff;
        font-weight: 700;
        font-size: 0.92rem;
        padding: 10px 16px;
        border-radius: 12px;
        cursor: pointer;
        box-shadow: 0 3px 0 var(--accent-dark);
      }
      .btn:active {
        transform: translateY(2px);
        box-shadow: 0 1px 0 var(--accent-dark);
      }
      .btn-secondary {
        background: #fff7e8;
        color: var(--ink);
        border-color: var(--border);
        box-shadow: 0 3px 0 #d4b990;
      }
      .btn-danger {
        background: var(--coral);
        border-color: #c23c2c;
        box-shadow: 0 3px 0 #c23c2c;
      }
      .error {
        color: var(--bad);
        font-size: 0.84rem;
        font-weight: 700;
        min-height: 18px;
      }
      .hidden { display: none !important; }
      .topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        margin-bottom: 18px;
      }
      .live-dot {
        display: inline-block;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: var(--green);
        margin-right: 6px;
        animation: pulse 1.6s ease-in-out infinite;
      }
      @keyframes pulse {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.55; transform: scale(1.2); }
      }
      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 12px;
        margin-bottom: 18px;
      }
      .kpi {
        padding: 16px;
      }
      .kpi-label {
        font-size: 0.74rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--muted);
      }
      .kpi-value {
        font-size: 1.85rem;
        font-weight: 800;
        margin-top: 4px;
      }
      .section {
        margin-bottom: 18px;
      }
      .chart {
        display: flex;
        align-items: flex-end;
        gap: 6px;
        height: 150px;
        padding: 12px 6px 4px;
        overflow-x: auto;
        border-bottom: 2px solid var(--border);
      }
      .bar-col {
        flex: 1;
        min-width: 28px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
        height: 100%;
        justify-content: flex-end;
      }
      .bar-count {
        font-size: 0.68rem;
        font-weight: 700;
        color: var(--muted);
      }
      .bar {
        width: 100%;
        max-width: 34px;
        border-radius: 6px 6px 2px 2px;
        background: linear-gradient(180deg, #43d3e0 0%, var(--accent) 100%);
        min-height: 4px;
      }
      .bar-day {
        font-size: 0.64rem;
        color: var(--muted);
        white-space: nowrap;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.86rem;
      }
      th, td {
        text-align: left;
        padding: 9px 10px;
        border-bottom: 1px solid #f0dfc2;
      }
      th {
        font-size: 0.74rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--muted);
      }
      .scroll-x {
        overflow-x: auto;
      }
      .actions {
        display: flex;
        align-items: center;
        gap: 8px;
      }
    </style>
  </head>
  <body>
    <div id="login-view" class="login-shell">
      <form id="login-form" class="card login-card" autocomplete="off">
        <div>
          <h1>Blockthem Admin</h1>
          <p class="sub">Sign in to view live dashboard stats</p>
        </div>
        <label>
          Username
          <input id="username" name="username" required autocomplete="username" />
        </label>
        <label>
          Password
          <input id="password" name="password" type="password" required autocomplete="current-password" />
        </label>
        <div id="login-error" class="error"></div>
        <button class="btn" type="submit">Sign In</button>
      </form>
    </div>

    <div id="dash-view" class="wrap hidden">
      <header class="topbar">
        <div>
          <h1><span class="live-dot"></span>Blockthem Live Dashboard</h1>
          <p id="updated-at" class="sub">Auto-refreshes every 10s</p>
        </div>
        <div class="actions">
          <button id="refresh-btn" class="btn btn-secondary" type="button">Refresh</button>
          <button id="logout-btn" class="btn btn-danger" type="button">Logout</button>
        </div>
      </header>

      <section class="kpi-grid">
        <div class="card kpi">
          <div class="kpi-label">Active Users (5m)</div>
          <div class="kpi-value" id="kpi-active">0</div>
        </div>
        <div class="card kpi">
          <div class="kpi-label">Live Sockets</div>
          <div class="kpi-value" id="kpi-sockets">0</div>
        </div>
        <div class="card kpi">
          <div class="kpi-label">Today Visitors</div>
          <div class="kpi-value" id="kpi-today">0</div>
        </div>
        <div class="card kpi">
          <div class="kpi-label">Total Users</div>
          <div class="kpi-value" id="kpi-total">0</div>
        </div>
        <div class="card kpi">
          <div class="kpi-label">Total Games</div>
          <div class="kpi-value" id="kpi-games">0</div>
        </div>
        <div class="card kpi">
          <div class="kpi-label">Live Rooms</div>
          <div class="kpi-value" id="kpi-rooms">0</div>
        </div>
      </section>

      <section class="card section">
        <h2>Day-wise Visited Users (Last 30 Days)</h2>
        <div id="daily-chart" class="chart"></div>
        <div class="scroll-x" style="margin-top: 12px;">
          <table>
            <thead>
              <tr>
                <th>Date (UTC)</th>
                <th>Unique Users</th>
                <th>Total Visits</th>
              </tr>
            </thead>
            <tbody id="daily-tbody"></tbody>
          </table>
        </div>
      </section>

      <section class="card section">
        <h2>Recently Active Players</h2>
        <div class="scroll-x">
          <table>
            <thead>
              <tr>
                <th>Player</th>
                <th>Rating</th>
                <th>W / L</th>
                <th>Last Seen</th>
              </tr>
            </thead>
            <tbody id="users-tbody"></tbody>
          </table>
        </div>
      </section>
    </div>

    <script>
      const loginView = document.getElementById('login-view');
      const dashView = document.getElementById('dash-view');
      const loginForm = document.getElementById('login-form');
      const loginError = document.getElementById('login-error');
      let refreshTimer = null;

      function esc(s) {
        return String(s || '').replace(/[&<>"']/g, (c) => ({
          '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
      }

      function showLogin(msg = '') {
        dashView.classList.add('hidden');
        loginView.classList.remove('hidden');
        loginError.textContent = msg;
        if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
      }

      function showDashboard() {
        loginView.classList.add('hidden');
        dashView.classList.remove('hidden');
        if (!refreshTimer) refreshTimer = setInterval(loadStats, 10000);
      }

      function formatAgo(ts) {
        if (!ts) return '-';
        const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
        if (s < 60) return s + 's ago';
        const m = Math.floor(s / 60);
        if (m < 60) return m + 'm ago';
        const h = Math.floor(m / 60);
        if (h < 24) return h + 'h ago';
        return Math.floor(h / 24) + 'd ago';
      }

      function renderStats(data) {
        document.getElementById('kpi-active').textContent = data.activeUsers;
        document.getElementById('kpi-sockets').textContent = data.liveSockets;
        document.getElementById('kpi-today').textContent = data.todayVisits;
        document.getElementById('kpi-total').textContent = data.totalUsers;
        document.getElementById('kpi-games').textContent = data.totalGames;
        document.getElementById('kpi-rooms').textContent = data.liveRooms;
        document.getElementById('updated-at').textContent = 'Updated ' + new Date().toLocaleTimeString() + ' · auto-refreshes every 10s';

        const daily = data.dailyVisits || [];
        const maxVal = Math.max(1, ...daily.map((d) => d.uniqueUsers));
        const chartEl = document.getElementById('daily-chart');
        chartEl.innerHTML = daily.length
          ? daily.slice().reverse().map((d) => {
              const pct = Math.max(4, Math.round((d.uniqueUsers / maxVal) * 100));
              return '<div class="bar-col">' +
                '<div class="bar-count">' + d.uniqueUsers + '</div>' +
                '<div class="bar" style="height:' + pct + '%;"></div>' +
                '<div class="bar-day">' + esc(d.day.slice(5)) + '</div>' +
                '</div>';
            }).join('')
          : '<div class="sub">No visits recorded yet.</div>';

        const dailyTbody = document.getElementById('daily-tbody');
        dailyTbody.innerHTML = daily.length
          ? daily.map((d) =>
              '<tr><td>' + esc(d.day) + '</td><td><strong>' + d.uniqueUsers + '</strong></td><td>' + d.totalVisits + '</td></tr>'
            ).join('')
          : '<tr><td colspan="3" class="sub">No data yet</td></tr>';

        const usersTbody = document.getElementById('users-tbody');
        const users = data.recentUsers || [];
        usersTbody.innerHTML = users.length
          ? users.map((u) =>
              '<tr><td>' + esc(u.avatar) + ' ' + esc(u.name) + '</td><td>' + (u.rating ?? 600) + '</td><td>' + u.wins + ' / ' + u.losses + '</td><td>' + formatAgo(u.lastSeenAt) + '</td></tr>'
            ).join('')
          : '<tr><td colspan="4" class="sub">No players yet</td></tr>';
      }

      async function loadStats() {
        try {
          const res = await fetch('/api/admin/stats', { credentials: 'include' });
          if (res.status === 401) {
            showLogin();
            return;
          }
          if (!res.ok) return;
          const data = await res.json();
          showDashboard();
          renderStats(data);
        } catch {
          // ignore transient network errors
        }
      }

      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        loginError.textContent = '';
        const username = document.getElementById('username').value.trim();
        const password = document.getElementById('password').value;
        try {
          const res = await fetch('/api/admin/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ username, password }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            loginError.textContent = data.error || 'Invalid credentials';
            return;
          }
          document.getElementById('password').value = '';
          await loadStats();
        } catch {
          loginError.textContent = 'Connection error';
        }
      });

      document.getElementById('refresh-btn').addEventListener('click', loadStats);
      document.getElementById('logout-btn').addEventListener('click', async () => {
        await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' });
        showLogin();
      });

      // Only reveals dashboard if a valid session cookie already exists
      loadStats();
    </script>
  </body>
</html>`;
