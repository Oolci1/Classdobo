(function () {
  'use strict';

  var STORAGE_KEY = 'classDoboData_v3_5';
  var nativeSetItem = Storage.prototype.setItem;
  var currentProfile = null;
  var saveTimer = null;
  var appLoaded = false;

  function showError(msg) {
    var el = document.getElementById('profile-error');
    if (el) el.textContent = msg || '';
  }

  async function fetchProfileData(name) {
    try {
      // 1) Endpoint /api/profiles/:name
      var res = await fetch('/api/profiles/' + encodeURIComponent(name));
      if (res.ok) {
        var row = await res.json();
        if (row && row.data && typeof row.data === 'object') {
          return row.data;
        }
      }

      // 2) Fallback: /api/profiles -> znajdź profil -> /api/classes
      var resAll = await fetch('/api/profiles');
      if (resAll.ok) {
        var all = await resAll.json();
        var list = Array.isArray(all) ? all : (all.profiles || []);
        var found = list.find(function (p) {
          return (p.name || '').toLowerCase() === name.toLowerCase();
        });
        if (found) {
          if (found.data && typeof found.data === 'object') return found.data;

          if (found.id) {
            var resClasses = await fetch('/api/classes?profile_id=' + encodeURIComponent(found.id));
            if (resClasses.ok) {
              var classes = await resClasses.json();
              return { classes: classes };
            }
          }
        }
      }
    } catch (err) {
      console.error('Odczyt profilu:', err);
    }
    return null;
  }

  async function saveProfileData(name, data) {
    try {
      var res = await fetch('/api/profiles/' + encodeURIComponent(name), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: data })
      });

      if (res.ok) return true;

      // Fallback: POST jeśli PUT nie jest wspierany
      var resPost = await fetch('/api/profiles/' + encodeURIComponent(name), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: data })
      });
      return resPost.ok;
    } catch (err) {
      console.error('Zapis profilu:', err);
      return false;
    }
  }

  function scheduleSave(data) {
    if (!currentProfile) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      saveProfileData(currentProfile, data);
    }, 400);
  }

  // Przechwycenie zapisu localStorage -> Supabase
  Storage.prototype.setItem = function (key, value) {
    nativeSetItem.call(this, key, value);

    if (key === STORAGE_KEY && currentProfile) {
      try {
        var parsed = JSON.parse(value);
        scheduleSave(parsed);
      } catch (err) {
        console.error('Błąd parsowania danych:', err);
      }
    }
  };

  function loadAppScript() {
    if (appLoaded) return;
    appLoaded = true;

    var script = document.createElement('script');
    script.src = 'app.js';

    script.onload = function () {
      // app.js nasłuchuje DOMContentLoaded, więc wywołujemy je ponownie
      document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));
      window.dispatchEvent(new Event('load'));
    };

    script.onerror = function () {
      showError('Nie udało się załadować app.js');
    };

    document.body.appendChild(script);
  }

  async function selectProfile(name, btn) {
    showError('');
    btn.disabled = true;

    currentProfile = name;

    // Pobierz dane z Supabase
    var remoteData = await fetchProfileData(name);

    // Ustaw stan przed startem app.js (bez wywoływania zapisu zwrotnego)
    if (remoteData && Object.keys(remoteData).length > 0) {
      nativeSetItem.call(localStorage, STORAGE_KEY, JSON.stringify(remoteData));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }

    // Aktualizuj nagłówek
    var activeEl = document.getElementById('active-profile');
    if (activeEl) activeEl.textContent = 'Profil: ' + name;

    // Ukryj ekran wyboru
    var screen = document.getElementById('profile-screen');
    if (screen) screen.classList.add('hidden');

    // Uruchom aplikację
    loadAppScript();

    btn.disabled = false;
  }

  function initProfileScreen() {
    var buttons = document.querySelectorAll('.profile-btn');
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var name = btn.getAttribute('data-profile');
        if (!name) return;
        selectProfile(name, btn);
      });
    });
  }

  // Zapisz ewentualne zmiany przed zamknięciem karty
  window.addEventListener('beforeunload', function () {
    if (!currentProfile) return;
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      var blob = new Blob([JSON.stringify({ data: data })], { type: 'application/json' });
      navigator.sendBeacon('/api/profiles/' + encodeURIComponent(currentProfile), blob);
    } catch (err) {
      // ignoruj
    }
  });

  document.addEventListener('DOMContentLoaded', initProfileScreen);
})();
