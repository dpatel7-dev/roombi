// Before anything is drawn: light or dark, so the page never flashes the wrong one.
(function () {
  var pick = 'auto'; try { pick = localStorage.getItem('roombi-look') || 'auto'; } catch (e) { /* private window */ }
  var mm = matchMedia('(prefers-color-scheme: dark)');
  window.roombiLook = {
    get: function () { return pick; },
    set: function (v) { pick = v; try { localStorage.setItem('roombi-look', v); } catch (e) { /* fine */ } apply(); },
    now: function () { return pick === 'auto' ? (mm.matches ? 'dark' : 'light') : pick; },
  };
  function apply() { var n = window.roombiLook.now(); document.documentElement.dataset.look = n; var m = document.querySelector('meta[name=theme-color]'); if (m) m.content = n === 'dark' ? '#171a28' : '#dfe5f2'; dispatchEvent(new Event('roombi-look')); }
  mm.addEventListener('change', apply); apply();
})();
