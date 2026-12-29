# Erreurs

Les codes de ce paquet. Ceux de camera-core, `CAMERA:…`, sont dans les [erreurs de GWEN](https://gwenjs.github.io/gwen/fr/api/errors).

## CAMERA3D:INVALID_BOUNDS {#camera3d-invalid-bounds}

L'option `bounds` ou `setBounds()` a reçu un côté qui n'est pas un nombre, un minimum à `Infinity` ou un maximum à `-Infinity` : la caméra n'a aucune place possible. En dev seulement. Avec l'option, aucune entité n'est créée. `setBounds()` garde les limites d'avant.

```txt
[use3DCamera()] maxY is NaN: y + height is -Infinity + Infinity.
Fix: Write bounds: { minX: 0, maxX: 1000, maxY: <number>, minZ: -50, maxZ: 50 }. A side left out is open.
```

Le plus souvent, une boîte a un champ infini pour laisser un côté ouvert. Donnez plutôt les côtés : voir [`setBounds()`](./index.md#setbounds-bounds). Les autres causes sont un champ de boîte absent ou `null` dans un fichier de données (JSON écrit `Infinity` comme `null`), un texte à la place d'un nombre, un minimum au-dessus de 3.4e38 ou un maximum sous -3.4e38, et un calcul faux. Un côté donné à `null` est ouvert, comme un côté absent.
