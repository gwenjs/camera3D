# Changelog

## [0.2.0](https://github.com/gwenjs/camera3D/compare/camera3d-v0.1.0...camera3d-v0.2.0) (2026-12-20)


### ⚠ BREAKING CHANGES

* **camera3d:** gwen.config.ts lists camera3d({ ... }) from @gwenjs/camera3d/module.
* **camera3d:** a look-at target with no 3D transform now logs
* **camera3d:** look-at reads the target 3D transform, not its Camera; a target with only a Camera is no longer followed.
* **camera3d:** followThirdPerson default offset is (0, 3, 6) in heading space (was z -6 in world space); the firstPerson eye offset turns with the target; follow, followThirdPerson and firstPerson read the target 3D transform, not its Camera; they throw CAMERA:FOLLOW_TARGET_DEAD, CAMERA:FOLLOW_TARGET_NO_TRANSFORM and CAMERA:INVALID_FOLLOW_OPTIONS and change nothing when they throw; lerp is time based.
* **camera3d:** shake is a rotation in radians (was a degrees value stored in maxX/maxY and no real rotation); the default decay is 1 per second (was a 0.8 per-frame factor); maxAngle above PI throws; shake can throw
* **camera3d:** a second orbit() call without angle keeps the current angle. It used to reset the angle to 0. Pass angle: 0 to restart at 0.
* **camera3d:** look-at, orbit and path waypoint lookAt now face the target.
* **camera3d:** entity 0 (index 0, generation 0) is now a valid look-at target.
* run the gwen plugin conformance workflow
* **camera3d:** engine.getStats().plugins lists only @gwenjs/camera3d after use(Camera3DPlugin())
* **camera3d:** the service key renderer:camera3d is now camera3d; inject("camera3d") replaces it
* **camera3d:** Camera3DExtensionSystem is installed as an instance, once per plugin install.

### Features

* **camera3d:** add Camera3DExtensionSystem (look-at and orbit) ([2883776](https://github.com/gwenjs/camera3D/commit/2883776833d5d6273171ff0eb2a9c45dedfc03cf))
* **camera3d:** add createCamera3DHandle ([e5a4696](https://github.com/gwenjs/camera3D/commit/e5a4696ec633ecce671410dca6cb4d5352105396))
* **camera3d:** add LookAtTarget and OrbitBehavior ECS components ([d1ce3ba](https://github.com/gwenjs/camera3D/commit/d1ce3ba84bfba749eeb1ef2bd00c9aba494b761b))
* **camera3d:** add public API barrel ([369113f](https://github.com/gwenjs/camera3D/commit/369113f5a522d3acc9f2bb75a565c438a9a35b93))
* **camera3d:** add real angular shake through addCameraShake ([21f0dfd](https://github.com/gwenjs/camera3D/commit/21f0dfdbe769570a049689f9280713f5a7de33f4))
* **camera3d:** add use3DCamera composable ([68dbcbe](https://github.com/gwenjs/camera3D/commit/68dbcbe6a440860dbc8069bceddfc05da54d7e3a))
* **camera3d:** add Use3DCameraOpts and Camera3DHandle types ([42ec187](https://github.com/gwenjs/camera3D/commit/42ec187ac3e75095cd4abd15be500b8aa22eb57c))
* **camera3d:** add useOrbit and useFirstPerson composables ([1558b8d](https://github.com/gwenjs/camera3D/commit/1558b8d3d6cbdfa23b33a731da8aef3c76285a45))
* **camera3d:** module options are an imported value ([fa98a5a](https://github.com/gwenjs/camera3D/commit/fa98a5a1249f8d82191fedd3ce2b8e62d75491d7))
* **camera3d:** own getCamera3dHandle by its scope, run the orbit on the camera clock, add the use3DCamera real-clock rule ([90ecde7](https://github.com/gwenjs/camera3D/commit/90ecde74be0fc79bcddf7d98096313c940086153))
* **camera3d:** provide the camera3d service key, schema augmentation, typed options ([7b2f0af](https://github.com/gwenjs/camera3D/commit/7b2f0af7b0c3715dd15ea2e089919428879a5606))
* **camera3d:** read follow targets through setCameraFollow and turn the offset with the heading ([a2841cd](https://github.com/gwenjs/camera3D/commit/a2841cd752ce72dd625d6e340ec9050c0df72712))
* **camera3d:** read look-at targets through the camera-core target reader ([9feac28](https://github.com/gwenjs/camera3D/commit/9feac285959c741394acdf078edf1c54f7478b65))
* **camera3d:** report a lost look-at target with camera3d:look-at-lost ([5f063cf](https://github.com/gwenjs/camera3D/commit/5f063cf4c0fd3c745feaf6391e86f745db971a97))
* **camera3d:** report a released pooled look-at target as dormant ([9ff01ab](https://github.com/gwenjs/camera3D/commit/9ff01ab0027e52416f14c3d9960cc2c03a9e5ef7))
* **camera3d:** start orbit at an angle, keep it on re-call, read and set it ([0b58ea0](https://github.com/gwenjs/camera3D/commit/0b58ea0fda9fb0bc7275cd4d53ba62b99f760743))
* **camera3d:** store the look-at target as an entity reference ([e7ad7b2](https://github.com/gwenjs/camera3D/commit/e7ad7b254270c26237d05f6d7ebefe43555f38a7))
* implement Camera3dService and register under 'renderer:camera3d' ([65bed15](https://github.com/gwenjs/camera3D/commit/65bed1505cb080652368390367114a30031a615b))
* make shake() decay and maxAngle configurable per call ([a20adb3](https://github.com/gwenjs/camera3D/commit/a20adb3d102dee1bbf015fa0a0f1137c887a4f15))


### Bug Fixes

* add module entry to vite build — dist/module.js was never generated ([0de5ee0](https://github.com/gwenjs/camera3D/commit/0de5ee0ca11f5ce2430c8a7531000711dfe35502))
* **camera3d:** chunk loops in seconds, camera-core verbs and requirement, framework peers ([dd6ff14](https://github.com/gwenjs/camera3D/commit/dd6ff14d7c1cee06f7f679cfa30bcf840cbab65a))
* **camera3d:** follow targets through entity references ([b35091c](https://github.com/gwenjs/camera3D/commit/b35091cf08dc33017febb39975ee6e3f97c892ff))
* **camera3d:** run the extension frame from the plugin setup and import with .js paths ([aaf3f53](https://github.com/gwenjs/camera3D/commit/aaf3f5342988fbf4ac5f5460d8870dc90d9c6d96))
* **camera3d:** turn the camera toward its target ([c15c925](https://github.com/gwenjs/camera3D/commit/c15c92506c94fdffc8f07b689c59d9e7c2f93dd1))
* correct auto-import name use3DCamera and augment GwenProvides for camera3d service ([7676851](https://github.com/gwenjs/camera3D/commit/7676851b9007849263e4dc2e8ff6f9de2426b182))
* format index ([3f99886](https://github.com/gwenjs/camera3D/commit/3f998866dd5c8990be70273651e1dfaedd0f32d9))
* linting errors ([f97f38a](https://github.com/gwenjs/camera3D/commit/f97f38a4b5603ea3232920c80c528ae28c465fb3))
* remove useless augment and service declaration ([dbde301](https://github.com/gwenjs/camera3D/commit/dbde3016946cbe6873f6dd9bb42a574a507cfb02))
* scafold issue and plugin setup ([c94bedf](https://github.com/gwenjs/camera3D/commit/c94bedfe4555e4b78022b4aaf39ef3000ddf375a))
* use double cast for viewportManager inject to satisfy TypeScript ([b7623cc](https://github.com/gwenjs/camera3D/commit/b7623cc4adfc9f277c709e345e2746fbebcc52e1))


### Continuous Integration

* run the gwen plugin conformance workflow ([cce9c56](https://github.com/gwenjs/camera3D/commit/cce9c563a84eda9ba10c14242c88afd6853b69d9))
