/* ---------------- Menu universel (03/12) : ce que layerpitch-picker.js sait du Backstage ---------------- */
// Admin seulement jusqu'au feu vert 'universal_menus'. Dates de dernière modification : RPC my_content_dates().
let contentDates = {};
async function loadContentDates() {
  if (!flagOpen('universal_menus')) return;
  const { data, error } = await window.LayerPitchSupabaseClient.getClient().rpc('my_content_dates');
  if (error) { console.warn('my_content_dates() en erreur, tri par date indisponible :', error.message || error); return; }
  contentDates = data || {};
}
function menuLists(kind) {
  if (kind === 'adreel') return { items: adReels, folders: adReelFolders };
  if (kind === 'track') return { items: library, folders: libraryFolders };
  if (kind === 'sfx') return { items: sfxLibrary, folders: sfxFolders };
  return { items: [], folders: [] };
}
window.LayerPitchPicker.config = {
  tr: key => tr(key),
  folders: kind => menuLists(kind).folders,
  info: (kind, id) => {
    const item = menuLists(kind).items.find(x => x.id === id);
    return { folderId: item ? item.folderId : null, modified: contentDates[kind + ':' + id] || null };
  }
};
function enableUniversalMenus() {
  if (!flagOpen('universal_menus')) return;
  window.LayerPitchPicker.enable();
  loadContentDates();
}
