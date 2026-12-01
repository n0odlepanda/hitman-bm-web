# File formats (Hitman: Blood Money, Glacier 1)

Status legend: **✔ verified** = checked against the real files of the Steam install (M00 unless stated otherwise) ·
**~ hypothesis** = from a reference or a hexdump, not yet confirmed by a working parser · **? unknown**.

All integers are little-endian. Offsets are byte offsets from the start of the file (or the decompressed body, for GMS).

References (read in step 0, BMEdit commit `74f752a`, 2025-12-06):
- **BMEdit** (MIT): `BMEdit/GameLib/Source/GameLib/{PRM,GMS,PRP}/*`, `BMEdit/Editor/Source/IO/ZIPLevelAssetProvider.cpp`, type database in `Assets/g1/*.json`.
- **ReHitmanTools** (GPLv2, read-only, no porting): `Tools/GMSInfo/include/TEX/*`.

---

## 1. The install

Steam install, 265 files, 4.16 GB:

| Ext | Count | Size | What |
|---|---|---|---|
| `.STR` | 1 | 1790 MB | `pc_eng.str`: audio stream bank, magic `IOISNDSTREAM` ✔. Each level's `.SND` references it by name ✔. Not needed for rendering. |
| `.BIK` | 34 | 1312 MB | Bink videos in `Movies/`. Ignored. |
| `.ZIP` | 68 | 1046 MB | One per scene. Plain zip, deflate ✔ (readable by `fflate`). |
| `.WAV` / `.WHD` | 68 / 68 | 91 / 8 MB | Per-scene audio (`.WAV` body + `.WHD` header table, ~). Ignored for now. |
| `.EXE` / `.DLL` | 4 / 18 | | Engine binaries. Never decompiled into this repo. |

`Scenes/` layout: `hideout/`, `M00`–`M13` (**no `M07`** on disk), plus loose `HitmanBloodMoney.{ZIP,WHD,WAV}` and `saveandcontinue.{ZIP,WHD,WAV}` directly in `Scenes/`.
Per mission folder: `Mxx_main`, `Mxx_premission`, `Mxx_postmission`, `Mxx_news`, `Loader_Sequence` (M00 has `M00_intro`, `M00_albino` instead of pre/post; M13 has `M13_intro`).

**First test level:** `Scenes/M00/M00_main.ZIP` (tutorial, *Death of a Showman*). It is actually the largest `_main` ZIP (52 MB); `hideout/hideout_main.ZIP` (30 MB) is the smallest fallback if M00 turns out too heavy.

## 2. Scene ZIP ✔

Standard zip. Entry names are full paths, e.g. `Scenes/M00/M00_main.PRM`. Three content sets:
- 36 ZIPs (`_main`, `_premission`, `_postmission`, `hideout_main`, …): `ANM BUF GMS LOC MAT OCT PRM PRP RMC RMI SGD SGP SND SUP TEX ZGF` + XML.
- 16 ZIPs (`_news`, `_intro`, `_albino`): same, without XML.
- 14 `Loader_Sequence.ZIP`: same, without `LOC` and XML.

Besides the scene files, `_main` ZIPs carry `menu/*.xml`, `money.xml`, `notoriety.xml`, `difficultysettings.xml` and 33 entries under `Shaders/PC/FX/` (HLSL `.fx` + `.get_date.dat`), useful later as a reference for material behaviour.

BMEdit finds each asset by extension (case-insensitive), one asset per kind per ZIP.

M00_main contents:

| File | Size | Kind (BMEdit `AssetKind`) |
|---|---|---|
| `.TEX` | 96.9 MB | textures |
| `.PRM` | 16.8 MB | geometry (primitives) |
| `.ANM` | 4.6 MB | animations |
| `.PRP` | 1.2 MB | properties (object instances + their properties) |
| `.SND` | 0.9 MB | sound definitions |
| `.MAT` | 0.6 MB | materials |
| `.BUF` | 0.45 MB | string/data pool used by GMS |
| `.OCT` | 0.37 MB | octree (collision/culling, ~) |
| `.LOC` | 0.32 MB | localisation tree |
| `.GMS` | 0.28 MB (1.09 MB inflated) | scene graph |
| `.SGP` / `.RMI` / `.RMC` | 14 / 8.5 / 4.6 KB | ? / room tree inside / room tree outside |
| `.SUP` / `.SGD` / `.ZGF` | 24 / 8 / 17 B | tiny; ZGF is a "dummy" per BMEdit |

## 3. PRM: geometry ✔ (container) / ~ (chunk contents)

Parsed in BMEdit by `PRM/PRMReader.cpp`, `PRMChunk.cpp`, headers in `Include/GameLib/PRM/`.

**Header** (16 bytes) ✔:

| Off | Type | Meaning | M00 |
|---|---|---|---|
| 0x0 | u32 | offset of chunk descriptor table | `0xFA70B0` |
| 0x4 | u32 | number of chunks | 22351 |
| 0x8 | u32 | same as 0x0 (BMEdit: duplicate) | `0xFA70B0` |
| 0xC | u32 | always 0 | 0 |

**Descriptor table** ✔: `count` × 16 bytes at the table offset; it ends exactly at end of file (`0xFA70B0 + 22351·16 = 0xFFE5A0 = file size`).

| Off | Type | Meaning |
|---|---|---|
| 0x0 | u32 | chunk data offset |
| 0x4 | u32 | chunk data size |
| 0x8 | u32 | "kind" (BMEdit: `declarationKind`, meaning unclear) |
| 0xC | u32 | unknown, 0 so far |

✔ Chunks are stored in order, back to back, starting at offset 0, and end exactly at the table. All chunk sizes except chunk 0 are multiples of 16 (alignment padding).
✔ `kind` histogram on M00: 1 → 20319, 2 → 1091, 3 → 475, 4 → 166, 5 → 101, 6 → 69, … up to 18. **Not** a chunk type: index, vertex and description chunks all have kind 1. Possibly a reference/usage count. ?

**Chunk types**: there is no explicit type tag. BMEdit classifies chunks heuristically (`PRMChunk::recognizeChunkKindAndSaveData`). In this project we instead **follow references** from the primitive ids that GMS entities point to. That works for every primitive on M00 (`src/formats/prm.ts`).

**Object graph** ✔ (all 1726 GMS-referenced primitives of M00 decode; 3940 parts, ~265k triangles):

```
description (64 B, starts 00 01 07 00)            <- GMS entity +0x0C points here
  +0x14 u32 mesh count, +0x18 u32 -> list chunk (u32 chunk ids)
  +0x20 6 × f32 bounding box (min xyz, max xyz)
    mesh (≥ 0x30 B; 0x40 or 0x80)
      +0x00 u32 tag, e.g. 0x00080189 / 0x00080181 / 0x0008018B (meaning ?)
      +0x0E u8  ~ LOD mask (0xFF, 0x3F seen)
      +0x12 u16 ~ material index
      +0x1C u32 ~ vertex format flags (0x00440080 for stride 16, 0x00800000 for 36, 0x00000800 / 0x00460000 for 40)
      +0x28 u32 -> list chunk of parts, +0x2C u32 part count
        part (16 B): u32 vertex count, u32 vertex chunk, u32 ?, u32 index chunk
```

The third part field takes values 0, 3, 6, 9, 12, 15 or a large number. ? 216 mesh records on M00 have part count 0; they are skipped for now. ?

The description header does **not** match BMEdit's `PRMDescriptionChunkBaseHeader` field for field (e.g. byte +1 is 1, where BMEdit expects `primPackType == 0`). We only rely on the fields above.

**Index chunk** ✔: u16 (1), u16 index count, then u16 indices. **Triangle list, clockwise** ✔ (D3D). For stride-0x24 vertices, which store float normals, the counter-clockwise face normal opposes the stored normal in 1820 of 1840 triangles. Index chunks are shared: chunk 303 on M00 is a quad (`0 1 2 1 3 2`) used by many sprite-like objects.

**Vertex chunk** ✔: `count × stride`, padded to 16 bytes. The stride is not stored in the part. We derive it from the chunk size (the only candidate where `ceil16(count × stride) == size`; for tiny ambiguous buffers the `CDCDCDCD` padding marks stride 0x28). Seen on M00: 0x28 (3779 parts), 0x24 (100), 0x10 (61).

| Stride | Layout (✔ = position verified, rest ~) |
|---|---|
| 0x10 | f32×3 position ✔, u32 colour (`FF FF FF aa`) |
| 0x24 | f32×3 position ✔, f32×3 normal ✔, u32 colour, f32×2 **UV at +0x1C** ✔ |
| 0x28 | f32×3 position ✔, u8×4 packed normal, u32 colour, f32×2 **UV at +0x14** ✔, u8×4 packed tangent, u8×4 packed binormal, `CD CD CD CD` |
| 0x34 | known from BMEdit, not seen in parts on M00 |

**Coordinates are local, not world** ✔. Every primitive is stored around its own pivot. 1211 of 1706 primitives have their centre within 300 units of the origin, including large ones such as `Island_01`. Shared primitives (e.g. `Fc00B_CouchChairA_01`, used by 5 entities) prove that placement must come from elsewhere: per-entity **transforms in PRP** (§6). Geometry is **Y-up** ✔ (the chair's centre is at y = 52, and placed objects keep local Y on world +Y).

**Worked example**, `ship02` (GMS primitive id 2723) ✔: description 2723 → list 2722 → mesh 2721 (tag `0x00080489`, material 646) → list 2720 → part 2719 = {4 vertices in chunk 2718 (stride 0x28), index chunk 303 (shared quad)}. *(An earlier version of this doc attributed chunks 2724–2726 to ship02; they belong to primitive 2730, `Cloud_14`.)*

**Open questions:** meaning of the mesh tag and the third part field, the LOD/variation scheme, the meshes with 0 parts, skinned meshes, the remaining vertex attributes.

## 4. GMS: scene graph ✔ (container + entity table)

Parsed in BMEdit by `GMS/GMSReader.cpp`, `GMSHeader.cpp`, `GMSEntries.cpp`, `GMSGeomEntity.cpp`.

**File header** (9 bytes) ✔:

| Off | Type | Meaning | M00 |
|---|---|---|---|
| 0x0 | u32 | decompressed body size | 1 090 688 |
| 0x4 | u32 | equals total file size here | 284 645 |
| 0x8 | u8 | 1 = body stored raw, 0 = compressed | 0 |

The body at +9 is **raw deflate** (no zlib header) ✔. `fflate.inflateSync` gives exactly the declared size.

**Body**: starts with a table of section offsets (BMEdit `GMSSectionOffsets`): 0x00 entities, 0x10 geom stats, 0x14 cluster info, 0x1C events, 0x30 materials, 0x34 pathfinder data, 0x38 legacy physics, 0x40 weapon handles, 0x44 excluded animations.
✔ Sanity signature: dwords at 0x4, 0x8, 0xC = `0, 0, 4`; 0x38 = `0xFFFFFFFF` (no legacy physics in BM).

**Entity table** ✔: at `body[0x0]`: u32 count (M00: 7864), then `count` × 8 bytes `{ u32 ref, u32 unk }`. The entity record lives at `4 × (ref & 0xFFFFFF)`; the top byte of `ref` is a flag byte. BMEdit adds an implicit `ROOT` entity (type `0x100021`) as index 0.

Entity record (64 bytes) ✔ for the fields marked:

| Off | Meaning |
|---|---|
| 0x00 | ✔ name: offset into **BUF** (NUL-terminated string) |
| 0x0C | ✔ PRM primitive id (chunk index of the description chunk), 0 = none |
| 0x14 | ✔ type id (79 distinct on M00, e.g. `0x200002` for static geometry, `0x10003F`) |
| 0x1C | collision bits |
| 0x30 | ✔ instance id |
| others | unknown |

✔ On M00, 4928 of 7864 entities have a primitive id, all within the PRM chunk range. Examples: `ship02` → 2723, `Island_01` → 2736, `Fc00B_CouchChairA_01` → 13930.

**Transforms and hierarchy are not in GMS** (as far as we use it). They come from **PRP** (§6). Entity *i* in GMS = PRP object *i + 1* ✔.

**Open questions:** meaning of the flag byte, the other sections, how the hierarchy is encoded.

## 5. BUF ✔ (partially)

Starts with the ASCII string `0123456789abcdef`. Used as a string pool for GMS entity names ✔ (and probably other GMS data).

## 6. PRP: properties ✔ (structure walk + transforms)

Parsed in BMEdit by `PRP/PRPReader.cpp`, `PRPHeader.cpp`, `PRPByteCode.cpp`, `PRPTokenTable.cpp`, `PRPZDefines.cpp`, and mapped onto objects by `Scene/SceneObjectPropertiesLoader.cpp`. Our implementation (`src/formats/prp.ts`) only walks the stream far enough to get transforms and the object tree.

**Header** ✔ (0x1F bytes):

| Off | Type | Meaning | M00 |
|---|---|---|---|
| 0x00 | char[14] | `IOPacked v0.1\0` ✔ | |
| 0x0E | u8 | "raw" flag | 0 |
| 0x0F | u32 | flags. Bit 2: strings are token-table indices | 13 |
| 0x17 | u32 | total keys (token table has keys + 1 strings) | 1844 |
| 0x1B | u32 | offset of the objects section, relative to 0x1F | `0x291B0` |

Then the **token table**: NUL-terminated strings (`ItemsGroup`, `ROOT\M00/M00_Character…`).

At `0x1F + offset`: u32 object count (M00: 9140, ? not equal to entities + 1 = 7865; maybe it also counts controllers), then **ZDefines**, then the **instruction stream**.

**Opcodes** ✔ (one byte, then operand). `0x80` set = "named" variant, same payload:

| Op | Name | Operand |
|---|---|---|
| 01 / 81 | Array | i32 count, items…, `7C` EndArray |
| 02 / 82 | BeginObject | – (ends at `7E`) |
| 04 / 84 | Container | i32 count, items (no end marker) |
| 05, 06, 07 | Char, Bool, Int8 | 1 byte |
| 08 | Int16 | 2 bytes |
| 09, 0A, 10 | Int32, Float32, Bitfield | 4 bytes |
| 0B | Float64 | 8 bytes |
| 0C / 8C | String | u32 token index (flag bit 2) or length + inline bytes |
| 0D / 8D | RawData | u32 length + bytes |
| 0E / 8E | Enum | 4 bytes |
| 0F | StringArray | u32 count + count × u32 token |
| 7C, 7D, 7E, 7F | EndArray, SkipMark, EndObject, EndOfStream | – |
| 03 / 83 | Reference | not seen; BMEdit doesn't implement it either |

**ZDefines** ✔: `Container(n)`, each `String name, Int32 kind, value`. Kind 2/3 = `Int32 len, Array(len) of Int32/Float32, EndArray`. Kind 0xC/0xE/0x10 = `String`. Kind 0x11 = `Container(m)` of `String`.

**Object tree** ✔. Objects come depth-first, starting with an implicit **ROOT**, then exactly the GMS entities in GMS order. M00 visits 7865 objects = 7864 entities + ROOT, and the stream ends cleanly. Per object:

```
BeginObject  <properties of the object's type>  EndObject
Container(c)  c × { String controllerName, BeginObject … EndObject }
Container(k)  k × <child object>              <- the scene hierarchy
```

So **the parent/child hierarchy comes from PRP**: depth up to 10 on M00. Top-level groups under ROOT on M00: `M00__Backdrop`, `M00/M00_Characters.zip` (the actual level, despite its name), `M00/M00_MAP.zip` (2D map), `M00/M00_Effects.zip`, `AllLevels/mainsceneincludes.zip` (menus, HUD), ~60 `CloneGroup_*` (templates for weapons and effects), plus audio/briefing/postfilter groups.

**Properties.** Every scene type derives from **ZGEOM**, whose properties come first (BMEdit `Assets/g1/ZGEOM.json`): `BoundingBox` (EBoundingBox), `Matrix` (ZMatrix33F = Array of 9 Float32), `Position` (ZVector3F = Array of 3 Float32), `IsInactive` (Bool), `PrimId` (Int32). ✔ The first 9-float array at depth 0 of an object block, followed directly by a 3-float array, is found in all 7865 objects.

### Transforms ✔

- **Positions are local to the parent object.** Under the 201 parents with a non-zero position, 511 of 551 children have small offsets, and none sit near their parent in world space. World = parent world × local, composed along the PRP tree.
- **The 3×3 is stored with X and Z swapped.** All stored matrices have det −1 (7859/7865; 6 degenerate). "No rotation" is stored as `[0,0,1, 0,1,0, 1,0,0]`, which appears 1596 times among mesh entities, while true identity never appears. Reading the 9 floats as columns c0, c1, c2 (BMEdit's ZMatrix33F mapping: `$0=M00, $1=M10, $2=M20`, …), the proper rotation is **[c2 c1 c0]** (`swapCols` in `src/formats/scene.ts`).
- **How the convention was chosen:** count world-space vertex positions shared between different placed objects (modular walls and floors meet exactly). swapCols 27 696, swapColsT 26 846, swapRowsT 19 930, swapRows 19 821. All four give det +1 and the same upright set, so they only differ in the ~550 rotated objects.
- **The world is Y-up**, like the PRM geometry. With swapCols, 3423 placed static objects map local Y exactly onto world +Y.
- **The world is left-handed (D3D)** ✔. Rendered as-is in right-handed three.js, sign texts read mirrored (`ATRIUM` backwards on `Sign_Atrium`). The viewer applies one Z mirror to every world matrix (`LEFT_TO_RIGHT_HANDED` in `src/formats/scene.ts`). That also turns the clockwise triangles into counter-clockwise front faces, so indices are used as stored.
- **`<Mxx>_MAP.zip` is not a safe group to filter.** In M00 it holds the in-game map (materials `Screens/InGameMap/…`), in M02 it holds the level itself (4280 ZSTDOBJ). The map is filtered by material path instead (§8).

### Type ids → classes

From BMEdit `Assets/TypesRegistry.json`. Entities with a primitive on M00:

| Type | Class | Count | Rendered as level geometry? |
|---|---|---|---|
| `0x200002` | ZSTDOBJ | 4187 | yes |
| `0x200006` | ZLNKOBJ | 49 | yes |
| `0x200027` | ZIKLNKOBJ | 6 | yes |
| `0x20001C` | ZBOUND | 76 | no (invisible volumes, e.g. `InsideBound_*`) |
| `0x8000xx` | lights (ZOMNILIGHT, ZSPOTLIGHT, …) | ~290 | no (light volume meshes) |
| `0x200110` | ZSHADOWMESHOBJ | 61 | no (fake shadows) |
| `0x2000E5` | ZParticleTemplate | 114 | no |
| `0x2003E9`, `0x2003E8` | ZHM3Actor, ZHitman3 | 40 | no (characters, later phase) |
| others | movement guides, map icons, boids, cloth, accessories | | no |

## 7. TEX: textures ✔

Parsed by `src/formats/tex.ts`. The entry-header field order was first read in ReHitmanTools (GPLv2, reference only); everything below is verified on M00 (all 1111 entries) and the other 13 `_main` levels.

**Header** (16 bytes): u32 offset of table 1, u32 offset of table 2, u32 (0), u32 (4).
- **Table 1** = 2048 × u32 entry offsets. **The slot is the texture id**: the entry's own index field equals its slot in all 1111 entries, and MAT `TXID` values point straight into it.
- **Table 2** = 2048 × u32, 14 non-zero on M00. ?

**Entry**:

| Off | Type | Meaning |
|---|---|---|
| 0x00 | u32 | entry size (bytes after this field) |
| 0x04 | char[4] | format, stored reversed (`1TXD` = DXT1). Values: `DXT1`, `DXT3`, `RGBA`, `U8V8`, `I8` (padded with spaces), `PALN`, (`PALO`) |
| 0x08 | char[4] | format again |
| 0x0C | u32 | texture id (= slot) |
| 0x10 | u16 | height |
| 0x12 | u16 | width |
| 0x14 | u32 | mip level count |
| 0x18 | u32, f32, u32 | unknown (0, 1.0, 0) |
| 0x24 | cstring | name, e.g. `BasicSurface/Wood/Wood_59` (can be empty) |
| … | per mip | `u32 size` + `size` bytes, largest first ✔ (sizes add up exactly in every entry) |
| … | PALN/PALO | `u32 count` + `count × 4` bytes palette (M00: 16 colours; unused slots are `CD CD CD CD`) |

**Pixel formats** ✔:

| Format | Bytes/pixel | Notes |
|---|---|---|
| DXT1 | 0.5 | standard BC1. 1-bit alpha used by alpha-tested materials. Mips down to 1×1 stored as one 8-byte block. |
| DXT3 | 1 | standard BC2 (explicit 4-bit alpha) |
| RGBA | 4 | byte order **R, G, B, A** ✔. The D3D-style B, G, R, A reading made wood blue. |
| I8 | 1 | 8-bit intensity. Shown as grey for now; possibly used as alpha/mask. ? |
| PALN | 1 | 8-bit palette index; palette entries read as R, G, B, A ~ |
| U8V8 | 2 | signed 2-channel (normal/bump map ~). **Not decoded yet.** On M00 one material uses it as its diffuse slot (a weapon). |

UV origin: rows are stored top to bottom and UVs follow D3D (v = 0 at the top), so textures are uploaded **without flipY**.

## 8. MAT: materials ✔

Parsed by `src/formats/mat.ts`. Worked out from hexdumps.

**Header** (16 bytes): u32 class table, u32 instance table, u32 0, u32 table 3 (?).
- **Class table**: offsets of the shader classes. On M00: Sprites, StaticShadow, StaticShadowTextureShadow, Glow, Bad, Standard, SkinCloth, Glass, Mirror, WaterSurface. Each has a property tree whose PATH names the `.fx` file.
- **Instance table**: 2048 × u32. **PRM mesh header +0x12 = index into this table** ✔. ship02's mesh → 646 `Backdrop/M00/Seaside_M00_01a_TransOnOpaque`. InsideBound → 858 `_Glacier/InsideBound`. All 14 `_main` levels resolve every material used by static geometry.
- **Instance** (0x30-byte header): +0x04 class index, +0x1C pointer to the root record of its property tree (`INST`).

**Property tree**: 16-byte records `{ char[4] tag (reversed), u32 a, u32 b, u32 kind }`:

| kind | meaning |
|---|---|
| 3 | container: `b` child records starting at offset `a` |
| 2 | inline integer `a` |
| 1 | `b` bytes at offset `a` (strings include their NUL) |
| 0 | float(s): `b == 1` → f32 bits inline in `a`; otherwise `b` floats at offset `a` |

Instance layout: `INST { NAME "<library path>", BIND [ properties… ] }`. Properties seen (each has NAME and ENAB):
- `RSTA` **RenderState**:
  - `BENA` blend enable, `BMOD` blend mode (TRANS, TRANS_ON_OPAQUE, ADD, ADD_BEFORE_TRANS, TRANSADD_ON_OPAQUE, SHADOW), `OPAC` opacity
  - `ATST` alpha test enable, `AREF` alpha reference 0..255
  - `FENA` fog enable, `CULL` (DontCare, OneSided, TwoSided)
  - `ZBIA` z bias (integer: 1–2 on signs, 7 on blood and bullet decals, 5 on glow strips), `ZOFF` z offset (float)
- `TEXT`: texture slot. NAME = `mapDiffuse`, `mapNormal`, `mapSpecularMask`, `mapEnvironment`, `mapReflectionMask`, `mapIllumination`, …; `TXID` = TEX id (0 = none); `TILU`/`TILV` = TILED or other.
- `COLO` (`v4DiffuseColor`, `v4SpecularColor`, …), `FLTV` (`v4BumpScale`, `fWobble…`), `BOOL` (`BumpEnabled`, `SpecularEnabled`, `ScrollEnabled`, …), `SCRL` (UV scroll speed `SPED`).

**How the viewer uses it** (`src/viewer/materials.ts`), checked against the `.fx` shaders in the level ZIP:
- **Alpha test:** `ATST`/`AREF` → three.js `alphaTest`. The shaders use `AlphaFunc=Greater`, `AlphaRef=<AlphaTestValue>`. Foliage uses AREF 127/165 and is TwoSided; fences use 56–242.
- **Blending only where `BENA` is set:** TRANS* → alpha blend, ADD* → additive, SHADOW → multiply. Alpha-tested materials stay in the opaque pass even when BENA is set.
- **Culling:** `CULL` TwoSided → double-sided; OneSided and DontCare → back-face culling (the shaders take `CullMode=<Culling>` from the material).
- **ZBIA:** no `DepthBias` in the shaders, so the engine applies it itself. The viewer maps it to `polygonOffset` (units −4 × bias). TRANS_ON_OPAQUE overlays get one extra step. This removed the z-fighting on the M00 pier: overlay `Mesh02` (`M00_City_02a_Fader`, ZBIA 1) is coplanar with `Prop_Pier_01`.
- **Helper materials are not drawn:** library paths `_Glacier/` (WorldColi, Collision, InsideBound), `Screens/` (in-game map), and any material whose diffuse texture is under `_TEST/` (bright green `_TEST/Worldcoli`).
- **Render-state counts** for the 1228 materials used by M00 static geometry: opaque 836, TRANS 105, TRANS_ON_OPAQUE 67, alpha-tested ~104, ADD ~44, SHADOW 12.

## 9. Other files (not needed for rendering yet)

| Ext | Notes |
|---|---|
| `.ANM` | Magic `MNA\0` ("ANM" reversed); contains strings like `anmcol:animation…`. |
| `.SND` | References `pc_Eng.str` by name ✔. |
| `.LOC` | Localisation tree (`AllLevels`, …); BMEdit/ReHitmanTools `BMLOC`. |
| `.OCT` | Contains floats like `-10930.6`, `-4218.2` (~ octree bounds). |
| `.RMI` / `.RMC` | Room trees inside/outside; same first floats as OCT (shared world bounds ~). |
| `.SGP` | ? |
| `.SUP` | Contains tag `DLCF`. ? |
| `.SGD` | 8 bytes: `FF FF FF FF CD CD CD CD`. ? |
| `.ZGF` | 17 bytes, contains `TFGZ` ("ZGFT" reversed). Dummy per BMEdit. |
| `pc_eng.str` | Magic `IOISNDSTREAM`. Audio. |

## Rendering pipeline

ZIP (fflate) → GMS entities (name, primitive id, type) + PRP tree (parent, matrix, position) → world matrices (+ left→right-handed mirror) → PRM primitive (meshes: positions, UVs, indices; mesh → MAT material) → MAT render state + TEX diffuse (DXT on the GPU via S3TC, CPU fallback) → three.js, one merged mesh per material ✔.

## Other levels (generic check)

All 14 `_main` levels load with the same parsers, in 0.4–1.0 s each (Node). Results:
- **PRP** always visits exactly entities + 1 objects.
- **Materials and textures:** every material used by static geometry resolves, no TEX id is missing, and every diffuse format except U8V8 decodes.
- **Vertex strides** are 40/36, plus a few 16 (no UV) in M01, M08–M13.
- **Placed static objects** (after the fixes): hideout 552, M00 3934, M01 4500, M02 4756, M03 6850, M04 6518, M05 4131, M06 10163, M08 7905, M09 6076, M10 6173, M11 6649, M12 7349, M13 1055.
- **M01 checked visually:** textured, coherent.
