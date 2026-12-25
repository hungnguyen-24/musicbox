# 3D Humanoid Avatar Model Sources (`REQ-015`)

All 3D humanoid avatar `.glb` assets in `public/models/` are stored locally for fast startup with **zero external runtime CDN dependencies**.

## Selected Models

| Local Path | Original Asset | Appearance | File Size | SHA-256 |
| --- | --- | --- | --- | --- |
| `public/models/avatar-female.glb` | `avatars/Asian/Asian_F_2_Casual.glb` | Realistic young East/Southeast Asian woman, red knit sweater, blue jeans, shoulder-length dark hair | `2,474,804` B (`2.36 MB`) | `c3d2942b6ef733198c78540b16a94f8b5d515837c32726448dcf32edb1a587a1` |
| `public/models/avatar-male.glb` | `avatars/Asian/Asian_M_2_Casual.glb` | Realistic young East/Southeast Asian man, white t-shirt, blue jeans, short dark hair | `1,899,396` B (`1.81 MB`) | `6b39a950c0d227d72c71fb980fa7996161c1f4f264dbfd2e5b2f5f18dca01d7c` |
| `public/models/avatar-neutral.glb` | `avatars/Asian/Asian_M_3_Casual.glb` | Realistic young East/Southeast Asian adult, neutral gray polo shirt, khaki trousers | `1,915,968` B (`1.83 MB`) | `3a3306c15969cd4f5e1bd861d63285587a9fd7a69621ecf8dbf686441458a2e6` |

## Upstream Source, Authors & License

- **glTF/GLB Conversion Repo:** `https://github.com/c-frame/valid-avatars-glb`
  - Raw URLs downloaded from `https://raw.githubusercontent.com/c-frame/valid-avatars-glb/main/`:
    - `avatars/Asian/Asian_F_2_Casual.glb`
    - `avatars/Asian/Asian_M_2_Casual.glb`
    - `avatars/Asian/Asian_M_3_Casual.glb`
  - Converted by: `vincentfretin` / `c-frame` using `glTF-Transform v3.8.0`
- **Original Library:** Validated Avatar Library for Inclusion and Diversity (**VALID**)
  - Repo: `https://github.com/xrtlab/Validated-Avatar-Library-for-Inclusion-and-Diversity---VALID` (also linked from `https://github.com/google/valid-avatar-library`)
  - Authors: Tiffany D. Do (University of Central Florida), Steve Zelenty (UCF), Mar Gonzalez-Franco (Google Labs), Ryan P. McMahan (UCF)
  - Paper: Do, T. D., Zelenty, S., Gonzalez-Franco, M., & McMahan, R. P. (2023). *VALID: a perceptually validated Virtual Avatar Library for Inclusion and Diversity*. Frontiers in Virtual Reality, 4. DOI: `10.3389/frvir.2023.1248915`
- **License:** **MIT License** (both upstream VALID and `c-frame/valid-avatars-glb`). Permits commercial use, modification, local bundling, and redistribution with copyright notice retained (`public/models/LICENSE.txt`).

```text
MIT License

Copyright (c) 2022 Tiffany Do

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Candidates Evaluated & Rejected

| Candidate | Source | Size | Reason Rejected |
| --- | --- | --- | --- |
| `Michelle.glb` | `mrdoob/three.js` (`examples/models/gltf/`) | `3.13 MB` | Originated from Adobe Mixamo — governed by Mixamo/Adobe terms rather than MIT/CC0 standalone redistribution. |
| `Soldier.glb` | `mrdoob/three.js` (`examples/models/gltf/`) | `2.06 MB` | Adobe Mixamo terms + military tactical soldier aesthetic does not fit a karaoke lounge. |
| `Xbot.glb` | `mrdoob/three.js` (`examples/models/gltf/`) | `2.79 MB` | Adobe Mixamo terms + featureless robot mannequin (task prefers realistic clothed humanoids). |
| `readyplayer.me.glb` | `mrdoob/three.js` (`examples/models/gltf/`) | `1.75 MB` | Ready Player Me proprietary terms (not MIT/CC0). |

## Binary GLB Inspection Inventory

Inspected via Node reading GLB v2 header + `JSON` chunk (`0x4E4F534A`) + `BIN` chunk (`0x004E4942`):

| Metric | `avatar-female.glb` | `avatar-male.glb` | `avatar-neutral.glb` |
| --- | --- | --- | --- |
| GLB Magic / Version | `glTF` (`0x46546c67`) / v2 | `glTF` (`0x46546c67`) / v2 | `glTF` (`0x46546c67`) / v2 |
| Valid Chunk Layout | Yes (`JSON` 63,236 B + `BIN` 2,411,540 B) | Yes (`JSON` 56,896 B + `BIN` 1,842,472 B) | Yes (`JSON` 59,392 B + `BIN` 1,856,548 B) |
| Meshes / Primitives | `8` / `8` (`H_DDS_HighRes`, eyes, glands, teeth, `h_wig`) | `7` / `7` (`H_DDS_HighRes`, eyes, glands, teeth) | `7` / `7` (`H_DDS_HighRes`, eyes, glands, teeth) |
| Materials / Textures | `2` (`_Body`, `Hair`, both `doubleSided: true`, `roughnessFactor: 0.5`) / `4` WebP | `1` (`_Body`, `doubleSided: true`, `roughnessFactor: 0.5`) / `2` WebP | `1` (`_Body`, `doubleSided: true`, `roughnessFactor: 0.5`) / `2` WebP |
| Required Extensions | `EXT_texture_webp`, `KHR_mesh_quantization`, `EXT_meshopt_compression` | `EXT_texture_webp`, `KHR_mesh_quantization`, `EXT_meshopt_compression` | `EXT_texture_webp`, `KHR_mesh_quantization`, `EXT_meshopt_compression` |
| Skins / Total Joints | `8` / `114` | `7` / `84` | `7` / `99` |
| Duplicate Node Names | None | None | None |
| Embedded Animations | `0` (static T-pose rig; animate procedurally via bones) | `0` (static T-pose rig; animate procedurally via bones) | `0` (static T-pose rig; animate procedurally via bones) |
| Facing Direction | **`+Z`** (`LeftEye.z = +0.124`, `Head.z = +0.063`, `LeftToeBase.z = +0.165`) | **`+Z`** (`LeftEye.z = +0.133`, `Head.z = +0.062`, `LeftToeBase.z = +0.179`) | **`+Z`** (`LeftEye.z = +0.133`, `Head.z = +0.061`, `LeftToeBase.z = +0.182`) |
| Bone Height (`HeadEnd.y`) | `1.716 m` | `1.795 m` | `1.822 m` |
| `Hips.y` / `LeftLeg.y` / `LeftFoot.y` / `LeftToeBase.y` | `1.002 m` / `0.514 m` / `0.091 m` / `0.031 m` | `1.012 m` / `0.531 m` / `0.090 m` / `0.034 m` | `1.012 m` / `0.536 m` / `0.099 m` / `0.037 m` |
| `Hips` & `RightHand` World Scale | **`0.01`** (cm-exported rig scaled down 100×) | **`0.01`** (cm-exported rig scaled down 100×) | **`0.01`** (cm-exported rig scaled down 100×) |

### Core Humanoid Bone Names (25/25 Present in All 3 Models)

No `mixamorig:` prefix is used. All three models share exact unprefixed names:

- **Torso & Head:** `Hips`, `Spine`, `Spine1`, `Spine2`, `Neck`, `Head`, `HeadEnd`, `LeftEye`, `RightEye`
- **Arms:** `LeftShoulder`, `LeftArm`, `LeftForeArm`, `LeftHand`, `RightShoulder`, `RightArm`, `RightForeArm`, `RightHand` (plus full 5-finger hierarchies: `Thumb1..4`, `Index1..4`, `Middle1..4`, `Ring1..4`, `Pinky1..4`)
- **Legs:** `LeftUpLeg`, `LeftLeg`, `LeftFoot`, `LeftToeBase`, `RightUpLeg`, `RightLeg`, `RightFoot`, `RightToeBase`

### Integration Notes for Three.js (`GLTFLoader`)

1. **Meshopt decoder REQUIRED:** All three files require `EXT_meshopt_compression`. Call `loader.setMeshoptDecoder(MeshoptDecoder)` using the self-contained inline-WASM module bundled inside Three.js (`three/examples/jsm/libs/meshopt_decoder.module.js`, 24.8 KB, MIT License, zero external network fetches).
2. **No embedded animation clips:** Standing singing/idle and seated sofa poses must be applied procedurally to the humanoid bones.
3. **Apply pose deltas relative to rest/bind quaternions:** `Hips` and limb bones have non-identity bind quaternions (e.g., `Hips` rest rotation ≈ `[0.81..0.90, 0, 0, 0.43..0.59]`). Capture each bone's rest quaternion (and world rest quaternion) once on clone and apply world-space delta rotations rather than overwriting `bone.rotation.set(...)`.
4. **Mic attachment scale warning:** Because `Hips` carries `scale = 0.01`, `RightHand`'s world scale is `0.01`. Compensate by dividing mic scale by `RightHand` world scale (or tracking `RightHand.getWorldPosition(...)` in avatar-root space) so the 3D microphone does not shrink 100×.
5. **Materials are already `doubleSided: true`:** Hair (`h_wig`) and body (`_Body`) render cleanly from all angles.
