(function () {
  'use strict';

  const KEY = 'classDoboData_v3_5';
  const nativeSetItem = Storage.prototype.setItem;
  let currentProfile = null;
  let saveTimer = null;

  Storage.prototype.setItem = function (k, v) {
    nativeSetItem.call(this, k, v);
    if (k === KEY && currentProfile) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        fetch(`/api/profiles/${encodeURIComponent(currentProfile)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: JSON.parse(v) })
        }).catch(err => console.error('Zapis Supabase:', err));
      }, 400);
    }
  };

  document.querySelectorAll('.profile-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const name = btn.dataset.profile;
      currentProfile = name;

      try {
        const res = await fetch(`/api/profiles/${encodeURIComponent(name)}`);
        if (res.ok) {
          const row = await res.json();
          if (row && row.data && Object.keys(row.data).length > 0) {
            nativeSetItem.call(localStorage, KEY, JSON.stringify(row.data));
          } else {
            localStorage.removeItem(KEY);
          }
        }
      } catch (err) {
        console.error('Odczyt Supabase:', err);
      }

      document.getElementById('profile-screen').classList.add('hidden');

      const script = document.createElement('script');
      script.src = 'app.js';
      document.body.appendChild(script);
    });
  });
})();
