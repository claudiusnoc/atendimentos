/* Pure row-order helpers shared by the grid and the Node regression tests. */
(function (root) {
  function move(items, fromIndex, toIndex) {
    if (!Array.isArray(items)) throw new TypeError('A lista de linhas deve ser um array.');
    if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex) || fromIndex < 0 || fromIndex >= items.length) return [...items];
    const result = [...items];
    const [item] = result.splice(fromIndex, 1);
    result.splice(Math.max(0, Math.min(result.length, toIndex)), 0, item);
    return result;
  }

  function targetIndexAfterDrop(fromIndex, targetIndex, afterTarget) {
    if (fromIndex < targetIndex) return targetIndex - (afterTarget ? 0 : 1);
    if (fromIndex > targetIndex) return targetIndex + (afterTarget ? 1 : 0);
    return fromIndex;
  }

  const api = { move, targetIndexAfterDrop };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AttendanceTableOrder = api;
})(typeof window !== 'undefined' ? window : globalThis);
