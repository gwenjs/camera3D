---
layout: home

hero:
  name: "@gwenjs/camera3d"
  text: "3D Camera for GWEN"
  tagline: Orbit, first-person, third-person, look-at, path animations and screen shake — all in a single composable.
  actions:
    - theme: brand
      text: Get Started
      link: /guide/getting-started
    - theme: alt
      text: API Reference
      link: /api/

features:
  - title: use3DCamera()
    details: One composable creates a camera entity, registers it, and cleans up automatically when the enclosing context is torn down.
  - title: Orbit & Look-At
    details: Auto-rotating showcase cameras, static look-at, and third-person follow — all declarative, no manual math.
  - title: First & Third Person
    details: Attach the camera to any entity with an eye offset, or follow from behind with a configurable 3D offset.
  - title: Camera Paths
    details: Play a sequence of waypoints with per-waypoint FOV and look-at overrides.
  - title: Screen Shake
    details: Add trauma-based screen shake, accumulated across multiple calls, with a decay per second, a maximum angle in radians and an optional move. A perspective camera really turns; an orthographic camera moves and turns only on roll.
  - title: Perspective & Orthographic
    details: Set the FOV and the orthographic zoom at any time via the Camera3DHandle; choose the projection type and the near/far planes in the `use3DCamera` options.
---
