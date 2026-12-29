# Errors

The codes of this package. Those of camera-core, `CAMERA:…`, are in the [errors of GWEN](https://gwenjs.github.io/gwen/api/errors).

## CAMERA3D:INVALID_BOUNDS {#camera3d-invalid-bounds}

The `bounds` option or `setBounds()` got a side that is not a number, a minimum of `Infinity` or a maximum of `-Infinity`: the camera has no place to be. Dev only. With the option, no entity is made. `setBounds()` keeps the bounds from before.

```txt
[use3DCamera()] maxY is NaN: y + height is -Infinity + Infinity.
Fix: Write bounds: { minX: 0, maxX: 1000, maxY: <number>, minZ: -50, maxZ: 50 }. A side left out is open.
```

Most often, a box has an infinite field to leave a side open. Give the sides instead: see [`setBounds()`](./index.md#setbounds-bounds). The other causes are a field of a box that is missing or `null` in a data file (JSON writes `Infinity` as `null`), a text in place of a number, a minimum above 3.4e38 or a maximum below -3.4e38, and a wrong calculation. A side given as `null` is open, like one left out.
