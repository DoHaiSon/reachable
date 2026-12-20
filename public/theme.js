// Runs before the page draws, so a saved theme shows without a flash.
// No saved choice: the page follows the device's light or dark setting.
// The colors match THEME_COLORS in src/theme.js.
(function () {
  try {
    var theme = localStorage.getItem('reachable.theme');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-theme', theme);
      var color = theme === 'dark' ? '#000000' : '#f2f2f7';
      document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) { meta.setAttribute('content', color); });
    }
  } catch (error) { /* storage blocked: follow the device */ }
  try {
    var entries = typeof performance !== 'undefined' && performance.getEntriesByType
      ? performance.getEntriesByType('navigation')
      : null;
    var navType = entries && entries.length ? entries[0].type : '';
    if (navType !== 'reload' && sessionStorage.getItem('reachable.lastRun')) {
      document.documentElement.setAttribute('data-cached-run', '');
    }
  } catch (error) { /* storage blocked: show splash normally */ }
})();
