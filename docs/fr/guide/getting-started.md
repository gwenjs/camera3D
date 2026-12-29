# Démarrage

## Installation

```bash
pnpm add @gwenjs/camera3d
```

## Configuration du module

Enregistrez le module dans `gwen.config.ts` :

```ts
// gwen.config.ts
import { defineConfig } from '@gwenjs/app'
import camera3d from '@gwenjs/camera3d/module'

export default defineConfig({
  modules: [camera3d()],
})
```

Cela enregistre `Camera3DPlugin` (il exécute lui-même la frame d'orbite, de visée et de chemin) et l'auto-import `use3DCamera`.

## Créer votre première caméra

Appelez `use3DCamera()` dans une fonction de setup `defineSystem`, `defineActor` ou `defineScene`. L'entité caméra est créée immédiatement et détruite automatiquement quand le contexte est démonté. `use3DCamera` est la forme normale dans un jeu ; `useCamera` de `@gwenjs/camera-core` est la brique pour écrire un plugin de caméra personnalisé.

Les viewports déclarés dans `gwen.config.ts`, ou `main` par défaut quand aucun n'est déclaré, existent dès que l'hôte de rendu est installé : tous les `setup` de plugin et toutes les factories de scène, de système ou d'acteur peuvent donc les lire. `viewport:add` est émis à l'installation, et `set()` sur un id déjà enregistré redimensionne le viewport.

```ts
import { use3DCamera } from '@gwenjs/camera3d'

defineSystem('GameCamera', () => {
  const cam = use3DCamera({
    viewport: 'main',
    projection: { type: 'perspective', fov: Math.PI / 3 },
    position: { x: 0, y: 5, z: 10 },
  })

  cam.lookAt({ x: 0, y: 0, z: 0 })
})
```

## Suivi en troisième personne

```ts
import { use3DCamera } from '@gwenjs/camera3d'

defineSystem('ThirdPersonCamera', () => {
  const cam = use3DCamera({ viewport: 'main' })

  onUpdate(() => {
    // playerId est un EntityId résolu par ailleurs
    // L'avant est -Z, donc z: 6 est derrière le joueur. Le décalage tourne avec lui.
    cam.followThirdPerson(playerId, {
      offset: { x: 0, y: 3, z: 6 },
      lookAt: playerId,
    })
  })
})
```

Sans `position`, la caméra commence derrière le joueur et le regarde, puis glisse après lui. Pour commencer ailleurs, donnez une `position`.

## Utiliser le service impératif

En dehors d'un contexte de setup de système, utilisez le `Camera3dService` enregistré par le plugin :

```ts
const service = engine.inject('camera3d')
const cam = service.getCamera3dHandle({ viewport: 'main' })

if (cam) {
  cam.orbit({
    target: { x: 0, y: 0, z: 0 },
    radius: 20,
    speed: 0.5,
    elevation: Math.PI / 6,
    autoRotate: true,
  })
}
```

`getCamera3dHandle()` retourne `null` si le viewport n'est pas enregistré.

## Orientation de la caméra

Une caméra à la rotation `(0, 0, 0)` regarde vers -Z. La rotation est un ensemble d'angles d'Euler dans l'ordre YXZ (lacet `rotY`, puis tangage `rotX`, puis roulis `rotZ`), et un `rotX` positif incline la vue vers le haut.

`lookAt`, `orbit` et le `lookAt` d'un point de passage de chemin règlent `rotY` et `rotX` pour que la caméra regarde sa cible. Avec `d` le vecteur unitaire de la caméra vers sa cible, `rotY = atan2(-d.x, -d.z)` et `rotX = asin(d.y)`. Une caméra exactement sur sa cible reçoit `rotX` et `rotY` à 0.

Une entité cible est lue par sa transformation 3D, jamais par sa `Camera`. `firstPerson` copie le tangage, le lacet et le roulis de cette transformation. Une cible perdue (détruite, emplacement recyclé, pas de transformation 3D, ou acteur d'un pool que son pool a libéré) laisse la rotation telle quelle.

Pour réagir à une cible perdue, écoutez `camera3d:look-at-lost`. Il est émis une fois par caméra et par cible, avec `reason` à `"destroyed"`, `"no-transform"` ou `"dormant"` (il est émis de nouveau quand le pool acquiert un acteur libéré puis le libère de nouveau) :

```ts
engine.hooks.hook('camera3d:look-at-lost', ({ cameraId, targetId, reason }) => {
  console.warn(`caméra ${cameraId} a perdu ${targetId} : ${reason}`)
})
```

C'est la convention des maths GWEN : `vec3Forward()` vaut `(0, 0, -1)` et `quatFromEuler` utilise l'ordre YXZ (voir `docs/api/math.md` dans gwenjs/gwen).
