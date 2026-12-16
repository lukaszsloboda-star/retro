'use strict';
{
  const $ = (s) => document.querySelector(s);
  const recent = (() => { try { return JSON.parse(localStorage.getItem('retro:recent') || '[]'); } catch { return []; } })();

  $('#create-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      const res = await fetch('/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
      if (!res.ok) throw new Error();
      const { id, ownerToken } = await res.json();
      try { localStorage.setItem('retro:owner:' + id, ownerToken); } catch {}
      location.href = '/r/' + id;
    } catch {
      btn.disabled = false;
      $('#join-error').textContent = 'Nie udało się utworzyć pokoju. Spróbuj ponownie.';
      $('#join-error').hidden = false;
    }
  });

  $('#join-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = new FormData(e.target).get('code').trim();
    const code = (raw.match(/\/r\/([\w-]+)/) || [null, raw])[1];
    const res = await fetch('/api/rooms/' + encodeURIComponent(code)).catch(() => null);
    if (!res || !res.ok) { $('#join-error').textContent = 'Nie znaleziono pokoju o takim kodzie.'; $('#join-error').hidden = false; return; }
    location.href = '/r/' + encodeURIComponent(code);
  });

  if (recent.length) {
    $('#recent').hidden = false;
    for (const r of recent) {
      const a = document.createElement('a');
      a.className = 'roomrow'; a.href = '/r/' + encodeURIComponent(r.id); a.style.textDecoration = 'none'; a.style.color = 'inherit';
      const n = document.createElement('span'); n.className = 'rn'; n.textContent = r.name;
      const sp = document.createElement('span');
      const d = document.createElement('span'); d.className = 'muted'; d.textContent = new Date(r.visitedAt).toLocaleDateString('pl-PL');
      a.append(n, sp, d);
      $('#room-list').append(a);
    }
  }
}
