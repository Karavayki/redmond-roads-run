// Settings kept in the browser's site storage. Some browsers block storage (private modes, strict
// privacy settings); reading then gives the default and writing does nothing, so the game still runs.
export const store = {
  get(key, def = null) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? def : v;
    } catch (e) {
      return def;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      /* not saved */
    }
  },
};
