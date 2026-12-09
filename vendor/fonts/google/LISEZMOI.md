# Polices servies par LayerPitch

Polices Google téléchargées une fois par `node scripts/fetch-local-fonts.js` (aucune page ne contacte Google : audit vie privée du 9/12, I5).
Toutes sont sous **SIL Open Font License 1.1** (texte complet dans `licences/`), qui autorise de les redistribuer à condition de garder ces mentions :

- Inter : Copyright 2020 The Inter Project Authors (https://github.com/rsms/inter)
- Space Grotesk : Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk)
- JetBrains Mono : Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)
- Caveat : Copyright 2014 The Caveat Project Authors (https://github.com/googlefonts/caveat)
- Poppins : Copyright 2020 The Poppins Project Authors (https://github.com/itfoundry/Poppins)
- Sora : Copyright 2019 The Sora Project Authors (https://github.com/sora-xor/sora-font)
- Manrope : Copyright 2018 The Manrope Project Authors (https://github.com/googlefonts/manrope)
- Playfair Display : Copyright 2017 The Playfair Display Project Authors (https://github.com/clauseggers/Playfair-Display), with Reserved Font Name "Playfair Display"
- Fraunces : Copyright 2018 The Fraunces Project Authors (https://github.com/undercasetype/Fraunces)
- DM Serif Display : Copyright 2014-2018 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'. All Rights Reserved. Source is a trademark of Adobe in the United States and/or other countries. Copyright 2019 Google LLC.
- Spectral : Copyright 2017 The Spectral Project Authors (https://github.com/productiontype/Spectral)
- Zilla Slab : Copyright 2017, The Mozilla Foundation
- IBM Plex Mono : Copyright © 2017 IBM Corp. with Reserved Font Name "Plex"

Trois d'entre elles ont un « nom réservé » (Playfair Display, IBM Plex / « Plex », DM Serif Display / « Source ») : les fichiers sont servis tels que Google les produit (sous-ensembles latin et latin-ext), sans modification de nos mains.
Pour ajouter une police : l'ajouter dans FAMILIES de ce script, relancer, puis `npm run bump-version`.
