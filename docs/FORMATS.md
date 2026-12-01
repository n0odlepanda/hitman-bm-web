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

**Chunk types**: there is no explicit type tag. BMEdit classifies them heuristically (`PRMChunk::recognizeChunkKindAndSaveData`):
- *Description* (~): ≥ 64 bytes; u16 `kind` at +0x2 ∈ {0,1,4,6,7,8,10,11,12}, byte at +0x1 (`primPackType`) = 0; contains chunk indices (`ptrParts` u16 at +0x14, `ptrObjects` u16 at +0x1C) and a bounding box at +0x20 (2 × 3 floats). Also `textureId` (+0x4) and `materialIdx` (+0x16).
- *Index buffer* (~): u16 unknown, u16 index count, then u16 indices.
- *Vertex buffer* (~): size is a multiple of the vertex stride. Known strides: `0x10`, `0x24`, `0x28`, `0x34`. For stride `0x28` the last 4 bytes of each vertex are padding `CD CD CD CD` (MSVC debug fill).

**Worked example**, M00 object `ship02` (GMS primitive id 2723) ~:
- chunk 2723 (64 B): description. Floats at +0x20..+0x37 look like a bounding box. Contains `0x0AA2` (2722).
- chunk 2724 (32 B): `01 00 | 0C 00 | 00 00 01 00 02 00 …` → 12 u16 indices (4 triangles), all < 6.
- chunk 2725 (240 B): 6 × 0x28-byte vertices, `CDCDCDCD` at +0x24 of the first ✔. First 12 bytes are plausible float positions.
- chunk 2726 (16 B): `6, 2725, 3, 2724` → looks like a mesh record: vertex count 6 → vertex chunk 2725, and (3?) → index chunk 2724.

So an object is a small graph of chunks linked by chunk index. Exact meaning of each field is step 2.

**Open questions:** vertex layout per stride (position/normal/UV/…), what `kind` in the descriptor means, how LODs/variations (`nextVariation`, `totalVariations`) work, how a description points to its meshes, skinned meshes (`boneDeclOffset`).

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

**Transforms are not in GMS.** Per BMEdit's type database (`Assets/g1/ZGEOM.json`), a `ZGEOM` has properties `Matrix` (`ZMatrix33F`) and `Position`; these live in **PRP**, one property block per GMS entity (~). Parent/child structure comes from GMS (`parentGeomIndex`, depth levels) ~.

**Open questions:** meaning of the flag byte, the other sections, how the hierarchy is encoded.

## 5. BUF ✔ (partially)

Starts with the ASCII string `0123456789abcdef`. Used as a string pool for GMS entity names ✔ (and probably other GMS data).

## 6. PRP: properties ~

Parsed in BMEdit by `PRP/PRPReader.cpp`, `PRPHeader.cpp`, `PRPByteCode*.cpp`, `PRPTokenTable.cpp`, `PRPZDefines.cpp`. Also HBM_PRPTool.

**Header** ✔ (0x1F bytes):

| Off | Type | Meaning | M00 |
|---|---|---|---|
| 0x00 | char[14] | `IOPacked v0.1\0` ✔ | |
| 0x0E | u8 | "raw" flag | 0 |
| 0x0F | u32 | flags | 13 |
| 0x17 | u32 | total keys (size of the token table) | 1844 |
| 0x1B | u32 | offset of the ZDefines section | `0x291B0` |

After the header comes a table of NUL-terminated strings (seen: `ItemsGroup`, `ROOT\M00/M00_Character…`). The body is a **bytecode stream** of typed values (opcodes), interpreted against a type database (BMEdit `Assets/TypesRegistry.json` + `Assets/g1/*.json`) to produce each object's properties.

**Open questions:** opcode set (needs BMEdit `PRPOpCode` / `PRPByteCodeHandlers` reading in step 4), how objects map to GMS entities, ZDefines.

## 7. TEX: textures ✔ (container + entry header)

Not in BMEdit. Layout from ReHitmanTools (GPLv2, reference only), confirmed on M00.

**Header** ✔ (16 bytes): u32 offset of table 1, u32 offset of table 2, u32 (0), u32 (4).
- M00: table 1 at `0x5C611E0`, table 2 at `0x5C631E0`; file ends at `0x5C651E0`.
- ✔ Both tables are **2048 × u32**. Table 1: offsets of texture entries (1111 non-zero on M00). Table 2: 14 non-zero values. ?

**Entry header** ✔:

| Off | Type | Meaning |
|---|---|---|
| 0x00 | u32 | entry size |
| 0x04 | char[4] | format, stored reversed: `1TXD` = DXT1 |
| 0x08 | char[4] | format again |
| 0x0C | u32 | index (= the slot in table 1, ~) |
| 0x10 | u16 | height |
| 0x12 | u16 | width |
| 0x14 | u32 | mip level count |
| 0x18 | u32 | unknown (0) |
| 0x1C | f32 | unknown (1.0) |
| 0x20 | u32 | unknown (0) |
| 0x24 | cstring | name, e.g. `BasicSurface/Simple/ColorWhite_01` |

✔ Formats on M00: DXT1 493, DXT3 261, RGBA 179, U8V8 104, I8 45, PALN 29 (+ PALO possible). All dimensions ≤ 4096.
✔ Examples: `#128 64×64 DXT1, 7 mips`, `#129 256×256 DXT1, 9 mips`.

**Open questions:** mip data layout after the name (per mip: u32 size + data, ~), palettes for PALN/PALO, U8V8 (likely a normal/bump map), what table 2 is. How PRM `textureId` / MAT map to TEX index.

## 8. Other files (not needed for rendering yet)

| Ext | Notes |
|---|---|
| `.MAT` | Starts with offsets, then 16-byte padded names like `Sprites`, `Array`, `Ambient` (~ material/shader parameter names). Needed in step 3/4. |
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

## Rendering pipeline (plan)

ZIP (fflate) → GMS entities (name, primitive id, type) + PRP properties (matrix + position) → PRM primitive (meshes: vertices + indices) + MAT/TEX (textures) → Three.js scene.
