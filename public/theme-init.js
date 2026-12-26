(function () {
  try {
    var saved = localStorage.getItem('kovix_theme');
    var root = document.documentElement;
    if (saved === 'light') {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    } else {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    }
  } catch (e) {}
})();
