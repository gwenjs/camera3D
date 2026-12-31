# Référence API

## `use3DCamera(opts?)`

Crée une entité caméra 3D liée à un viewport. L'entité est détruite automatiquement quand le contexte englobant (système, acteur, scène) est démonté. `use3DCamera` est la forme normale dans un jeu ; `useCamera` de `@gwenjs/camera-core` est la brique pour écrire un plugin de caméra personnalisé.

```ts
import { use3DCamera } from '@gwenjs/camera3d'

const cam = use3DCamera({
  viewport: 'main',           // défaut : 'main'
  priority: 0,                // défaut : 0
  position: { x: 0, y: 5, z: 10 }, // défaut : aucune, voir plus bas
  projection: {
    type: 'perspective',      // 'perspective' | 'orthographic'
    fov: Math.PI / 3,         // perspective uniquement, défaut : Math.PI/3
    zoom: 1,                  // orthographique uniquement, défaut : 1
    near: 0.1,                // défaut : 0.1 (perspective) | -1 (orthographique)
    far: 1000,                // défaut : 1000 (perspective) | 1 (orthographique)
  },
  bounds: { minY: 0 },        // défaut : aucune, voir setBounds()
})
```

### Où la caméra commence

- Avec une `position`, même l'origine, la caméra commence là, puis glisse vers ce qu'elle suit. Un axe absent vaut 0 : TypeScript demande les trois, c'est donc pour JavaScript et les fichiers de données.
- Sans `position`, elle commence sur la première cible qu'elle suit, `offset` et limites compris, puis glisse. Une cible créée pendant une mise à jour est suivie dès le pas suivant. Un `lookAt` vise depuis la place de chaque image, dès la première. Une cible de `lookAt` créée pendant une mise à jour est regardée dès le pas suivant.
- Sans `position`, sans rien à suivre et sans chemin, elle reste à l'origine.

Dans tous les cas, les [limites](#setbounds-bounds) s'appliquent dès la première image : la place d'une caméra perspective, ou ce que montre une caméra orthographique, reste à l'intérieur.

`setPosition()` donne aussi une place à la caméra, tout comme `playPath()` ou `orbit()` après un pas : un suivi demandé ensuite glisse depuis elle.

**Retourne :** `Camera3DHandle`

**Lève :** `CameraViewportNotFoundError` si le viewport n'est pas enregistré. Les viewports déclarés dans `gwen.config.ts`, ou `main` par défaut quand aucun n'est déclaré, existent dès que l'hôte de rendu est installé : tous les `setup` de plugin et toutes les factories de scène, de système ou d'acteur peuvent donc les lire. `viewport:add` est émis à l'installation, et `set()` sur un id déjà enregistré redimensionne le viewport.

**Lève :** `GwenPluginNotFoundError` (`CORE:PLUGIN_NOT_FOUND`) en dev quand camera-core n'est pas installé : rien ne dessinerait la caméra. Dans une scène, ou sur un moteur démarré, l'appel lève avant la création de toute entité. Dans le `setup` d'un plugin ou d'un système avant le démarrage, camera-core peut encore arriver : `engine.start()` rejette s'il n'est pas venu. Le correctif est `modules: [camera3d()]` dans `gwen.config.ts`. Sans fichier de config, attendez `engine.use(CameraCorePlugin())` avant la première scène : une scène qui l'installe elle-même avec `useSystem()` crée sa caméra dans `onEnter`, pas dans sa factory. `Camera3DPlugin` lui-même n'est pas nécessaire pour dessiner la caméra, mais [certains appels en ont besoin](#sans-le-plugin).

---

## `Camera3DHandle`

Retourné par `use3DCamera()` et `Camera3dService.getCamera3dHandle()`.

Un handle vit plus longtemps que la `Camera` de son entité :

| Appel | L'entité est vivante et n'a pas de `Camera` | L'entité est détruite |
|---|---|---|
| `activate`, `deactivate`, `setRotation`, `setFov`, `setZoom` | lève [`CAMERA:NOT_A_CAMERA`](https://gwenjs.github.io/gwen/fr/api/errors#camera-not-a-camera), et n'écrit rien | ne fait rien : un nettoyage peut appeler `deactivate()` |
| `setPosition`, `follow`, `followThirdPerson`, `firstPerson`, `orbit`, `playPath`, `shake` | lève la même erreur | lève la même erreur |

Tant qu'une boucle de query est ouverte, le moteur [retient les ajouts, les retraits et les destructions](https://gwenjs.github.io/gwen/fr/api/camera-core#verbs-in-a-query-loop). Les appels de ce tableau les comptent : une caméra créée là est acceptée, une caméra retirée là lève `CAMERA:NOT_A_CAMERA`, et deux secousses s'additionnent. `setOrbitAngle()` et `getOrbitAngle()` voient une orbite lancée là. La cible d'un suivi est l'exception : créée là, elle lève `CAMERA:FOLLOW_TARGET_DEAD` ; détruite là, elle est encore acceptée.

### Méthodes partagées

#### `follow(targetId, opts?)`

Suit le transform 3D d'une entité, avec une caméra perspective ou orthographique. Un `Camera` sur la cible n'est pas lu. Supprime tout chemin, look-at et orbite actifs. Une caméra qui n'a [pas encore de place](#ou-la-camera-commence) commence sur la cible.

| Paramètre | Type | Défaut | Description |
|-----------|------|--------|-------------|
| `targetId` | `EntityId` | — | Entité à suivre. Elle doit être vivante et avoir un transform 3D. |
| `opts.lerp` | `number` | `0.1` | Part de la distance parcourue par 1/60 s, de 0 à 1 (1 = instantané). Il dépend du temps : même vitesse à toute fréquence d'image. Le premier saut d'une caméra sans `position` ne l'utilise pas. |
| `opts.offset` | `Vec3` | `{0,0,0}` | Distance gardée par rapport à la cible, en unités monde |
| `opts.offsetSpace` | `"world" \| "heading"` | `"world"` | `"world"` garde le décalage sur les axes du monde. `"heading"` le tourne avec le lacet de la cible. L'avant est -Z, donc `z: 6` est 6 unités derrière elle. |

**Lève** (rien ne change quand l'appel lève : le suivi, le look-at et l'orbite précédents restent) :

- `CameraFollowTargetDeadError` (`CAMERA:FOLLOW_TARGET_DEAD`) : la cible est détruite.
- `CameraFollowTargetNoTransformError` (`CAMERA:FOLLOW_TARGET_NO_TRANSFORM`) : la cible n'a pas de transform 3D.
- `CameraFollowTargetDormantError` (`CAMERA:FOLLOW_TARGET_DORMANT`) : la cible est un acteur d'un pool que son pool a libéré. Une cible libérée sans transform 3D reçoit d'abord `CAMERA:FOLLOW_TARGET_NO_TRANSFORM`. Le pool libère à la fin de la frame : un suivi demandé dans la frame du `release()` est donc accepté, et la frame suivante déclenche `camera:follow-lost` avec la raison `dormant`.
- `CameraInvalidFollowOptionsError` (`CAMERA:INVALID_FOLLOW_OPTIONS`) : une option sort de sa plage, par exemple `lerp` au-dessus de 1.

#### `setPosition(x, y, z)`

Téléporte vers une position absolue en espace monde. Supprime tout suivi, chemin, visée `lookAt()` et orbite actifs.

#### `playPath(waypoints, opts?)`

Lance un chemin : la caméra va vers un point de passage à la fois, sur sa `duration` en secondes. `0` est une coupe. Supprime tout suivi, orbite et chemin actifs. Un `lookAt()` reste. Sans `loop`, la caméra reste à la fin du chemin.

| Champ | Ce que fait le chemin |
|---|---|
| `position` | Déplace la caméra, depuis le point précédent ou depuis sa place. |
| `lookAt` | Vise un point ou une entité dès le premier pas du segment, sans transition. |
| `rotation` | Tourne la caméra, chaque axe par le plus court. Toute visée l'emporte sur elle. |
| `fov`, `zoom` | Va vers cette valeur : `fov` en radians pour une caméra perspective, `zoom` pour une orthographique. |
| `easing` | Courbe le déplacement, la rotation et le `fov` ou le `zoom`. Par défaut `linear`. |

Un champ absent ne change pas la caméra. `onWaypoint(index)` s'exécute pour chaque point atteint, le dernier aussi, puis `onComplete` si le chemin ne boucle pas. Ils s'exécutent une fois les caméras du pas placées : ce qu'ils changent se voit au pas suivant, tout ensemble. Un chemin lancé dans `onComplete` se joue.

Dans une pause (`timeScale` 0, ou une simulation suspendue), un chemin en cours garde la dernière visée de la caméra, même si la cible de son `lookAt` bouge. Un chemin lancé dans la pause vise une fois, puis garde cette visée. Un `setRotation()` fait dans la pause se voit. Le premier pas qui a du temps vise de nouveau le `lookAt`. Avec `clock: "real"`, le chemin continue. Plus de détails dans [chemins de caméra](https://gwenjs.github.io/gwen/fr/api/camera-core#camera-paths).

Un chemin appelé dans le même pas que `orbit()` ou `setOrbitAngle()` part de la place que la caméra avait avant cet appel : ils la déplacent au pas suivant.

Pour revenir à une orbite après le chemin, appelez `orbit()` dans `onComplete`. Le retour est une coupe. Lisez l'angle pendant que la caméra est en orbite :

```ts
const statue = { target: { x: 0, y: 1, z: 0 }, radius: 8, speed: 0.3, elevation: 0.4, autoRotate: true }
const angle = camera.getOrbitAngle() // undefined une fois le chemin lancé
camera.playPath(waypoints, { onComplete: () => camera.orbit({ ...statue, angle }) })
```

**Lève :** `CameraEmptyPathError` si `waypoints` est vide. Rien ne change alors : le suivi, l'orbite et le chemin précédents restent.

#### `setBounds(bounds)`

Garde la caméra dans le monde : donnez une boîte, ou les côtés qui l'arrêtent. `null` supprime les limites. L'option `bounds` de `use3DCamera` prend la même boîte ou les mêmes côtés.

Les côtés sont `minX`, `maxX`, `minY`, `maxY`, `minZ` et `maxZ`, le `BoundsOpts3D` de `@gwenjs/camera-core`. Un côté absent est ouvert : `{ minY: 0 }` est un sol sans plafond. Écrivez une boîte ou des côtés, pas les deux : TypeScript refuse les deux dans un même objet.

- Une caméra perspective : sa place reste à l'intérieur, en x, y et z. `holds` n'a aucun effet sur elle.
- Une caméra orthographique : tout ce qu'elle montre reste à l'intérieur en x et y (`holds: 'view'`, le défaut). Entre deux côtés fermés qui ne sont pas plus éloignés que la vue, la caméra reste au milieu. Avec `holds: 'center'`, seule sa place est gardée : les bords de l'image peuvent montrer l'extérieur. En z, c'est toujours sa place qui est gardée.

```ts
camera.setBounds({ x: 0, y: 0, z: -10, width: 4000, height: 2000, depth: 20 }) // la vue
camera.setBounds({ x: 0, y: 0, z: -10, width: 4000, height: 2000, depth: 20, holds: 'center' })
camera.setBounds({ minX: 0, maxX: 4000, minY: 0 }) // un sol, deux murs, pas de plafond
```

Chaque appel remplace tout : un côté absent est de nouveau ouvert, et sans `holds` la vue est de nouveau gardée. Quand la taille de la vue n'est pas connue (pas de `ScreenPlugin`, un conteneur de taille 0), la place est gardée et camera-core avertit une fois en dev, `CAMERA:BOUNDS_NO_VIEW_SIZE`. La taille de la vue est celle d'une caméra qui n'est pas tournée.

**Lève :** [`CAMERA3D:INVALID_BOUNDS`](./errors.md#camera3d-invalid-bounds) en dev pour un côté qui n'est pas un nombre, ou infini du mauvais côté. Les limites d'avant restent.

#### `setViewport(viewportId)`

Relie la caméra à un autre viewport enregistré.

**Lève :** `CameraViewportNotFoundError` si le viewport n'est pas enregistré.

#### `shake(intensity, opts?)`

Ajoute du trauma de screen shake. Avec une caméra perspective, la vue tourne vraiment autour de ses propres axes, en radians, quelle que soit la direction de la caméra. Avec une caméra orthographique, la vue se déplace et seul le roll tourne. Les options sont les `ShakeOpts` de camera-core.

| Paramètre | Type | Défaut | Description |
|-----------|------|--------|-------------|
| `intensity` | `number` | — | Trauma à ajouter, 0 ou plus. Le total est plafonné à 1. |
| `opts.decay` | `number` | `1` | Trauma perdu par seconde, supérieur à 0. Avec `1`, `shake(0.5)` dure 0,5 s. |
| `opts.maxAngle` | `number \| { pitch?, yaw?, roll? }` | `0.03` (perspective), `0` (orthographique) | Rotation maximale en radians, de 0 à PI. Un nombre règle pitch, yaw et roll. Un objet règle chaque axe ; un axe omis vaut 0. Une caméra orthographique n'applique que le roll. |
| `opts.maxOffset` | `number \| { x, y }` | `0` (perspective), `20` (orthographique) | Déplacement maximal le long des axes droite et haut de la caméra. Perspective : unités du monde. Orthographique : pixels écran. |

Une option omise garde la valeur du `shake` précédent.

**Lève :** `CameraInvalidShakeOptionsError` (`CAMERA:INVALID_SHAKE_OPTIONS`) si `intensity` ou une option sort de sa plage, par exemple `maxAngle: 10` (une valeur en °). Rien n'est enregistré.

#### `activate()` / `deactivate()`

Active ou désactive le rendu de cette caméra.

---

### Méthodes spécifiques 3D

#### `followThirdPerson(targetId, opts?)`

Suivi troisième personne : la caméra reste à `offset` de la cible. Par défaut, le décalage suit le lacet de la cible (l'avant est -Z, donc `z: 6` est derrière elle), donc la caméra reste derrière la cible et tourne avec elle. Lève comme `follow`.

| Paramètre | Type | Défaut | Description |
|-----------|------|--------|-------------|
| `targetId` | `EntityId` | — | Entité à suivre |
| `opts.offset` | `Vec3` | `{x:0,y:3,z:6}` | Décalage caméra depuis la cible |
| `opts.offsetSpace` | `"world" \| "heading"` | `"heading"` | `"heading"` tourne le décalage avec la cible. `"world"` le garde sur les axes du monde. |
| `opts.lookAt` | `EntityId \| Vec3` | — | Entité ou position à regarder |
| `opts.lerp` | `number` | `0.08` | Part de la distance parcourue par 1/60 s, de 0 à 1. Le premier saut d'une caméra sans `position` ne l'utilise pas. |

#### `firstPerson(targetId, opts?)`

Attache la caméra à une entité. À chaque frame, elle copie le tangage, le lacet et le roulis de sa transformation 3D (jamais de sa `Camera`). Lève comme `follow`. Si la cible est perdue ensuite (y compris une cible d'un pool que son pool a libérée), la caméra garde sa dernière rotation et [`camera3d:look-at-lost`](#camera3d-look-at-lost) est émis une fois.

| Paramètre | Type | Défaut | Description |
|-----------|------|--------|-------------|
| `targetId` | `EntityId` | — | Entité pilotant la caméra |
| `opts.eyeOffset` | `Vec3` | `{x:0,y:1.7,z:0}` | Position des yeux depuis la cible. Elle tourne avec le lacet de la cible. |

#### `orbit(opts)`

Orbite autour d'un point fixe en espace monde.

| Paramètre | Type | Description |
|-----------|------|-------------|
| `opts.target` | `Vec3` | Point central de l'orbite |
| `opts.radius` | `number` | Distance depuis la cible |
| `opts.speed` | `number` | Vitesse de rotation (radians/seconde) |
| `opts.elevation` | `number` | Angle vertical (0 = équateur, π/2 = sommet) |
| `opts.autoRotate` | `boolean` | Rotation continue (défaut : `false`) |
| `opts.angle` | `number` | Angle de départ en radians. `0` est le côté +Z de la cible, `π/2` le côté +X. Omis : une caméra déjà en orbite garde son angle courant, toute autre caméra démarre à `0`. Un `0` explicite est respecté |

Un nouvel appel à `orbit()` sans `angle` garde l'angle atteint par la caméra, il ne le remet pas à `0`.

#### `getOrbitAngle()`

Retourne l'angle d'orbite courant en radians, ou `undefined` tant que la caméra n'est pas en orbite (aucun appel à `orbit()`, ou un `follow()`, `setPosition()`, `playPath()`, ... ultérieur a retiré l'orbite).

#### `setOrbitAngle(a)`

Définit l'angle d'orbite en radians. La caméra bouge à la prochaine avance. Toutes les autres options d'orbite sont conservées, `autoRotate` compris.

L'angle n'est pas normalisé : un angle négatif, ou supérieur à `2π`, est conservé (la position est périodique). Il est stocké en f32, donc il est relu arrondi. Sur une caméra qui n'est pas en orbite, `setOrbitAngle()` journalise un avertissement et ne change rien.

#### `lookAt(target)`

Oriente la caméra vers une entité ou un point à chaque frame.

Une entité est lue par sa transformation 3D, jamais par sa `Camera` : tout acteur doté d'une transformation convient, même s'il apparaît dans la même frame. Le `lookAt` entité d'un point de passage de chemin est lu de la même façon. Quand la cible est perdue (détruite, emplacement recyclé, pas de transformation 3D, ou acteur d'un pool que son pool a libéré), la caméra garde sa dernière rotation. Rien n'est levé : [`camera3d:look-at-lost`](#camera3d-look-at-lost) est émis une fois, et une cible sans transformation 3D logue aussi `CAMERA:FOLLOW_TARGET_NO_TRANSFORM` une fois. Une cible d'un pool ne logue rien : la caméra se tourne de nouveau vers elle dès que le pool l'acquiert.

#### `setRotation(x, y, z)`

Définit la rotation de la caméra en angles d'Euler en radians.

#### `setFov(fov)`

Définit le champ de vision (FOV) perspective en radians.

#### `setZoom(zoom)`

Définit le facteur de zoom orthographique.

---

## `Camera3DPlugin`

```ts
import { Camera3DPlugin } from '@gwenjs/camera3d'

await engine.use(Camera3DPlugin())
```

Exécute l'orbite sur `engine:before-update`, la visée de chaque caméra une fois qu'elle a sa place (un ajusteur de caméra de `@gwenjs/camera-core`, pour une caméra active), et enregistre le `Camera3dService` sous `'camera3d'`. Sur une caméra qui regarde quelque chose, la visée l'emporte sur un `setRotation()` du même pas.

### Sans le plugin

Une caméra est dessinée sans `Camera3DPlugin` : camera-core suffit. Ces appels ont besoin du plugin, ou de `Camera3DExtensionSystem` seul :

- `lookAt()`, `firstPerson()` et `orbit()`
- `followThirdPerson()` avec un `lookAt`
- `playPath()` avec un `lookAt` sur un point de chemin

En dev, ils lèvent `GwenPluginNotFoundError` (`CORE:PLUGIN_NOT_FOUND`) sans lui, et la caméra garde ce qu'elle faisait. En production, il n'y a pas de contrôle : la caméra suit encore sa cible ou joue son chemin, mais elle ne tourne pas. `lookAt()` n'a aucun effet, et `orbit()` arrête le suivi ou le chemin et laisse la caméra où elle est.

```txt
[lookAt()] Plugin or service "@gwenjs/camera3d" is not installed.
Fix: Add this line to gwen.config.ts: modules: [camera3d()]. With no config file, await engine.use(Camera3DPlugin()) before the first scene.
```

Dans le `setup` d'un plugin ou d'un système avant le démarrage, le plugin peut encore arriver : `engine.start()` rejette s'il n'est pas venu. Dans une scène, ou sur un moteur démarré, il doit être là au moment de l'appel : installé juste après, il arrive trop tard. Une scène qui installe `Camera3DExtensionSystem` avec `useSystem()` fait ces appels dans `onEnter`, pas dans sa factory ni dans le `setup` de ses systèmes.

---

## `Camera3dService`

Enregistré sous `'camera3d'` par `Camera3DPlugin`. Utilisez ce service en dehors des contextes composables.

```ts
const service = engine.inject('camera3d')
const handle = service.getCamera3dHandle(opts?)
```

`getCamera3dHandle(opts?)` accepte les mêmes options que `use3DCamera()` et retourne un `Camera3DHandle | null`. Retourne `null` (et logue un avertissement) si le viewport n'est pas trouvé. Contrairement à `use3DCamera()`, aucun cleanup n'est enregistré — vous gérez le cycle de vie de l'entité.

---

## Hooks

`Camera3DHooks` liste les hooks d'exécution de `@gwenjs/camera3d`. Importer le package les type sur `engine.hooks`.

### `camera3d:look-at-lost`

Émis sur `engine:after-update` quand une caméra active perd l'entité qu'elle regarde (`lookAt`, `firstPerson` ou le `lookAt` d'un point de passage de chemin), et de nouveau si cette caméra redevient active. La caméra garde sa dernière rotation.

```ts
engine.hooks.hook('camera3d:look-at-lost', ({ cameraId, targetId, reason }) => {
  // reason : 'destroyed' | 'no-transform' | 'dormant'
})
```

| Champ | Type | Description |
|-------|------|-------------|
| `cameraId` | `EntityId` | La caméra qui a perdu sa cible |
| `targetId` | `EntityId` | L'entité qu'elle regardait |
| `reason` | `"destroyed" \| "no-transform" \| "dormant"` | `"destroyed"` : l'entité a été détruite ou son emplacement recyclé. `"no-transform"` : l'entité est vivante sans transformation 3D ; `CAMERA:FOLLOW_TARGET_NO_TRANSFORM` est aussi logué une fois. `"dormant"` : l'entité est un acteur d'un pool que son pool a libéré ; rien n'est logué, et la caméra se tourne de nouveau vers elle dès que le pool l'acquiert. Un acteur de pool doit avoir au moins une ligne de composant pour que le pool le marque dormant. |

Il est émis une fois par caméra et par cible. Une caméra qui a un `lookAt` et un `lookAt` de point de passage signale chacun des deux. Il est émis de nouveau si la caméra a regardé ailleurs puis revient, ou pour une nouvelle cible perdue plus tard. Il est aussi émis de nouveau quand le pool acquiert le même acteur de pool puis le libère de nouveau. Une cible apparue dans la même frame n'est pas perdue.

---

## Types

### `Use3DCameraOpts`

```ts
interface Use3DCameraOpts {
  viewport?: string       // défaut : 'main'
  priority?: number       // défaut : 0
  position?: Vec3         // défaut : aucune, elle commence sur ce qu'elle suit
  bounds?: Box | BoundsOpts3D & { holds?: 'view' | 'center' } // défaut : aucune
  projection?: {
    type: 'perspective' | 'orthographic'
    fov?: number          // défaut : Math.PI/3 (perspective)
    zoom?: number         // défaut : 1 (orthographique)
    near?: number
    far?: number
  }
}
```

### `Box`

```ts
interface Box {
  x: number; y: number; z: number
  width: number; height: number; depth: number
  holds?: 'view' | 'center' // orthographique seulement, 'view' par défaut
}
```

### `Camera3dOptions`

Les options du module. `@gwenjs/camera3d/module` exporte aussi ce type.

```ts
interface Camera3dOptions {
  layers?: {
    main?: { order?: number }
  }
}
```
