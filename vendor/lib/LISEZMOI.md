# Bibliothèques servies par LayerPitch (audit vie privée du 9/12, I5)

Avant : chargées depuis jsDelivr et unpkg (l'adresse IP du visiteur leur était envoyée). Maintenant : fichiers identiques, copiés ici, versions figées.
Chaque fichier garde son empreinte SHA-384 d'avant (les balises et chargeurs la vérifient toujours ; `test_cdn_integrity.js` la contrôle).

| Fichier | Paquet npm | Licence | Texte |
|---|---|---|---|
| supabase-js@2.119.0.js | @supabase/supabase-js 2.119.0 | MIT | licences/supabase-js-LICENSE.txt |
| jszip@3.10.1.min.js | jszip 3.10.1 | MIT ou GPL-3.0 (on prend MIT) | licences/jszip-LICENSE.md |
| lamejs@1.2.1.min.js | lamejs 1.2.1 | LGPL-3.0 (fichier non modifié, chargé à part ; sources : https://github.com/zhuker/lamejs ; d'après LAME, https://lame.sourceforge.io/) | licences/lamejs-LICENSE.txt, licences/LGPL-3.0.txt, licences/GPL-3.0.txt |
| ogg-vorbis-decoder@0.1.20.min.js | @wasm-audio-decoders/ogg-vorbis 0.1.20 | MIT (+ libogg/libvorbis, BSD) | licences/ogg-vorbis-decoder-LICENCE.txt, licences/xiph-libogg-libvorbis-BSD.txt |
| WasmMediaEncoder@0.7.0.min.js, wasm-media-encoders-ogg@0.7.0.wasm | wasm-media-encoders 0.7.0 | MIT (le .wasm « ogg » embarque libvorbis, BSD) | licences/wasm-media-encoders-LICENSE.txt, licences/xiph-libogg-libvorbis-BSD.txt |

Mettre à jour une bibliothèque = télécharger la nouvelle version, changer le nom du fichier ET l'empreinte partout (voir `test_cdn_integrity.js`), puis `npm run build` et `npm run bump-version`.
**ffmpeg** (GPL) : `vendor/ffmpeg/core*/` est déjà servi par le dépôt depuis le début ; l'adresse unpkg de `vendor/ffmpeg/ffmpeg/const.js` n'est qu'une valeur par défaut jamais utilisée (voir le commentaire dans ce fichier).
