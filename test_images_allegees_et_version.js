// Allègement des images avant envoi et message « nouvelle version » (1/12) : branchés sur les pages qui envoient des
// images, traduits, et leurs règles de décision.
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
let failed = 0;
const check = (label, ok) => { console.log((ok ? 'OK   ' : 'ÉCHEC ') + label); if (!ok) failed++; };

const window = {};
window.top = window.self = window;
new Function('window', read('layerpitch-image-resize.js'))(window);
const R = window.LayerPitchImageResize;
check('5000 × 5000 ramené à 2000 × 2000', R.targetSize(5000, 5000).width === 2000 && R.targetSize(5000, 5000).height === 2000);
check('portrait : le côté le plus long fait 2000', R.targetSize(1000, 4000).width === 500 && R.targetSize(1000, 4000).height === 2000);
check('jamais agrandie', R.targetSize(800, 600).width === 800 && !R.targetSize(800, 600).scaled);
check('WebP animé reconnu', R.isAnimated(new Uint8Array(Buffer.from('RIFFxxxxWEBPVP8Xxxxxxxxxxxxxxx ANIMxxxx')), 'image/webp'));
check('PNG animé reconnu', R.isAnimated(new Uint8Array(Buffer.from('xPNGxxxxacTLxxxx')), 'image/png'));
check('PNG fixe non reconnu comme animé', !R.isAnimated(new Uint8Array(Buffer.from('xPNGxxxxIHDRxxxxIDAT')), 'image/png'));

const V = {};
V.top = {}; V.self = V; // page intégrée : seule la lecture de version est exposée
new Function('window', 'document', 'location', read('layerpitch-version-check.js'))(V, {}, {});
check('numéro de version lu dans une page', V.LayerPitchVersionCheck.versionIn('<script src="layerpitch-i18n.js?v=1796146061437"></script>') === 1796146061437);

['layerpitch-backstage.html', 'atelier.html', 'studio.html'].forEach(page => {
  const html = read(page);
  check(page + ' charge les deux modules', /<script src="layerpitch-image-resize\.js\?v=\d+">/.test(html) && /<script src="layerpitch-version-check\.js\?v=\d+">/.test(html));
  check(page + ' porte le repère de version', V.LayerPitchVersionCheck.versionIn(html) > 0);
});
['layerpitch-backstage.html', 'atelier.html', 'layerpitch-studio-albums.js'].forEach(f => check(f + ' allège avant envoi', read(f).includes('LayerPitchImageResize.shrink(')));

const dict = {};
new Function('window', read('layerpitch-i18n.js'))(dict);
['fr', 'en'].forEach(l => {
  const d = dict.LAYERPITCH_I18N[l];
  check(l + ' : textes du bandeau et du journal', ['newVersionMessage', 'newVersionReload', 'newVersionLater'].every(k => d.shared[k]) && !!d.backstage.imageShrunk);
});

if (failed) { console.error(failed + ' échec(s)'); process.exit(1); }
