# Editable GLB verification

## Results

Windows x64 on this machine, release build. Exported the five joined maps with terrain, embedded input files and mapped trees. No template trees in the measurements. The [size comparison](../../../../docs/glb.md#editing-individual-objects) gives the cost per file and area. The five GLBs together grew from 678,117,236 to 1,455,828,036 bytes.

| Map | Objects | Buildings | Road and rail segments | Junctions | Piers |
|---|---:|---:|---:|---:|---:|
| boston | 159,853 | 73,287 | 52,661 | 8,638 | 3,426 |
| tokyo | 333,138 | 221,782 | 64,571 | 16,918 | 10,914 |
| osaka | 398,193 | 274,233 | 63,225 | 23,473 | 15,975 |
| bangkok | 279,881 | 191,791 | 41,278 | 11,111 | 11,108 |
| kamikochi | 1,245 | 62 | 383 | 3 | 11 |

- All 1,172,310 objects have distinct names and independent meshes within their file. No two primitives share a position accessor. All 761,155 drawn houses were present. The 222,118 segment objects count visible input rows after clipping. Shared junctions and generated structures count separately. A fully covered row has no visible surface.
- All five grouped GLBs matched the bytes of the release exporter at the base revision on the same inputs. Previously exported files can predate corrections in the city files. A fresh export reads the baked road positions, deck widths, clearance and tree locations. Both embedded inputs matched the files on disk byte for byte.
- Khronos glTF Validator reported no errors or warnings on the ten joined GLBs and the editable Tokyo tile. The two embedded input views appear as unused by the triangle scene.
- On Tokyo tile `0_0`, Three.js loaded 397 buildings, 504 visible segments, 98 junctions and 155 piers. In each feature layer with neighbours, changing one object's position and one vertex left the next object's world matrix and vertex intact. The whole scene was checked for shared geometry.
- The GLB crate passed 152 tests, including comparisons with the viewer on the five maps. The file tests cover flat and terrain inputs, optional source, template trees, quantization and thread counts. Fixtures cover infrastructure, which the five measured maps lack. The C interface produced identical bytes to Rust. The C# smoke test passed on Kamikōchi, including editable shapes, cancellation and reload. Formatting, Clippy with warnings denied and the documentation build passed. Cargo warns that the executable and library use the same Windows debug symbol filename.

## Review

- Fault found and repaired: with `--editable --small` one forest over the whole of Kamikōchi doubled the step of all heights from 2 to 4 cm, although it stayed in metres itself. The step is now that of the grouped form, 2 cm.
- Every object lies where the row it names does, and every layer has the surface of the grouped scene, in both forms: on nine golden files, Kamikōchi, Boston, Tokyo, Osaka and Bangkok (`glb/tests/editable.rs`).
- The grouped form was compared with the exporter built from `main`: the same bytes on the five areas, by default and with `--small`, and on Kamikōchi and Boston with `--flat --trees`.
- Khronos glTF Validator: no errors or warnings on the small editable GLBs of Kamikōchi (18,563,148 bytes) and Boston (206,580,084 bytes).
- All eight views of Kamikōchi were taken from its small editable GLB and looked at. They differ from the city render by 0.064 to 0.301 %, along the edges of roads. The views of the other four areas were not taken in this form.

## Reproduction

```powershell
$areas = 'bangkok','tokyo','osaka','kamikochi','boston'
$env:TERRABAKE_MAPS = ($areas | ForEach-Object { "$PWD/data/baked/$_.city.parquet" }) -join ';'
cargo test --locked --release --manifest-path glb/Cargo.toml -- --include-ignored
cargo build --locked --release --manifest-path glb/Cargo.toml
New-Item -ItemType Directory -Force -Path data/glb-review | Out-Null
foreach ($area in $areas) {
    .\glb\target\release\terrabake-glb.exe "data/baked/$area.city.parquet" -o "data/glb-review/$area.glb"
    .\glb\target\release\terrabake-glb.exe "data/baked/$area.city.parquet" --editable -o "data/glb-review/$area-editable.glb"
}
# With terrabake serve running on its default port
node viewer/tools/compare-glb.mjs --glb 'data/glb-review/{area}.glb' --terrain --asis --all --jobs 1 --run grouped
node viewer/tools/compare-glb.mjs --glb 'data/glb-review/{area}-editable.glb' --terrain --asis --all --jobs 1 --city grouped --run editable
```

## Visual review

All 52 named views were taken and reviewed in both forms alongside the city render and the difference image. The table records the editable screenshot. Both percentages compare with the same city camera at 1600 × 1000, excluding counters. A pixel differs when a channel differs by more than 16 out of 255. All 104 comparisons passed the 0.5 % limit. The largest editable difference was 0.488 % at Osaka castle walls. Small differences follow edges, road cuts and depth ordering.

Plain means all plain layers on terrain with no distance simplifications and trees hidden to match the city view. The viewer drew the triangles directly with `shapes=1`. For the four dense editable cities the browser loaded each scene once and moved the camera to each recorded position with the same screenshot and comparison tools. The commands above can also load each view separately.

| Area | View | Layers | Failed checks | Area items | Verdict | Grouped % | Editable % | Note | Screenshot | SHA-256 |
|---|---|---|---|---|---|---:|---:|---|---|---|
| bangkok | overview | Plain | None | Pass | Pass | 0.238 | 0.253 | River bends and built-up extent align | bangkok-overview-glb.png | `cedda0239c2bce7dd3b27edfabf51b694763353502898ccd585576b1fb26e476` |
| bangkok | river-bridges | Plain | None | Pass | Pass | 0.111 | 0.112 | Bridges reach both banks | bangkok-river-bridges-glb.png | `2e3d4c74bd0fb7de699428ba7aaaf2634f028148cde79535f995b8341cc9afeb` |
| bangkok | rama8-bridge | Plain | None | Pass | Pass | 0.071 | 0.073 | River span and approaches remain continuous | bangkok-rama8-bridge-glb.png | `d04996cc1ded95377318cb5ee68ed6a5a9601ce2ad56ea13a73cb7bf735f5d02` |
| bangkok | elevated-rail | Plain | None | Pass | Pass | 0.134 | 0.140 | Raised line clears the rooftops and street | bangkok-elevated-rail-glb.png | `e0628d15b943b85418b74ee3ef46180a8a7190ab10bec4468650012754472b05` |
| bangkok | markings | Plain | None | Pass | Pass | 0.086 | 0.090 | Parallel road edges and crossings remain distinct | bangkok-markings-glb.png | `655667f1f8b130dfb6b85cd2eba4ed61f3a124df1d8fc39bad2882d90deb4445` |
| bangkok | expressway | Plain | None | Pass | Pass | 0.131 | 0.137 | Branching decks stay above the road | bangkok-expressway-glb.png | `76f95f624253f27daac7f85e41b99738eb00b18777c3b684f61b4e453eaa04a1` |
| bangkok | canals | Plain | None | Pass | Pass | 0.186 | 0.193 | Canals pass under the roads | bangkok-canals-glb.png | `b54bb3e3cfad8b405b5e67f38e994d1f8f8013cf732b1d03040b0273a3722326` |
| bangkok | viaduct-edge | Plain | None | Pass | Pass | 0.072 | 0.072 | Viaduct ends at the map edge | bangkok-viaduct-edge-glb.png | `b1382483a60b6f555c62b41795037113b10af6910ed5958b908f0368680b22eb` |
| bangkok | old-town | Plain | None | Pass | Pass | 0.199 | 0.204 | Open grounds and river bends agree | bangkok-old-town-glb.png | `bb1a370cf34e97b487afb4eef7be9d4261be44f734329cc2e3dd89df44e835ea` |
| bangkok | seam-river | Plain | None | Pass | Pass | 0.114 | 0.118 | No break in river or bridge | bangkok-seam-river-glb.png | `96be7fd6b7ff29631cf469a4bd9265d48e9b16a2058b5c43751174486ae3a4a6` |
| tokyo | overview | Plain | None | Pass | Pass | 0.197 | 0.203 | Harbour and palace grounds agree | tokyo-overview-glb.png | `ee227ecd772e4776c749524fe0ee8ccd8dc82c4f6f73f5cf757f48ecbf2979a2` |
| tokyo | palace-moats | Plain | None | Pass | Pass | 0.220 | 0.221 | Water encloses the palace grounds | tokyo-palace-moats-glb.png | `4165f33bd7177a7b457955a0dc22a6357582983e933177e4d992101588854944` |
| tokyo | tokyo-station | Plain | None | Pass | Pass | 0.249 | 0.248 | Rail tracks and station roofs align | tokyo-tokyo-station-glb.png | `d8cf9fb27f1fb52d517a5e9abfbf1638c85dc9743c083c0e18f3cb77d7a60591` |
| tokyo | shuto-expressway | Plain | None | Pass | Pass | 0.168 | 0.173 | Deck stays above the water and road | tokyo-shuto-expressway-glb.png | `8916ae46c8dbd0adaf6c6a5908c228875645d9f992e18097ff39f990f8d69269` |
| tokyo | marunouchi-towers | Plain | None | Pass | Pass | 0.244 | 0.243 | Towers are separate along the tracks | tokyo-marunouchi-towers-glb.png | `374ab3c534f6191190b30175a1da66f7d7493d94270cd5bca70d2f8188bce8ef` |
| tokyo | chidorigafuchi-portal | Plain | None | Pass | Pass | 0.367 | 0.369 | Portal and ramp remain visible by the moat | tokyo-chidorigafuchi-portal-glb.png | `0f4f73ab0c4ef819326cec3fd59110126f2675f07e5e07ed871ebab2c6a5c118` |
| tokyo | hama-rikyu-expressway | Plain | None | Pass | Pass | 0.195 | 0.197 | Layered ramps follow the same curve | tokyo-hama-rikyu-expressway-glb.png | `d18a9ddaeca98d4a0b4933b67b381ec02ddb6e4cbfef8df109471486485fcefe` |
| tokyo | palace-walls | Plain | None | Pass | Pass | 0.381 | 0.384 | Paths and moat edges stay continuous | tokyo-palace-walls-glb.png | `2c729ba94b2f91c1a4602b825363a740700ff1b7600fab63dce6b6a397523dc6` |
| tokyo | aoyama | Plain | None | Pass | Pass | 0.197 | 0.204 | Open cemetery and surrounding blocks agree | tokyo-aoyama-glb.png | `17e3b271041632faf92a00afefbe571525fb2924ff3705b1af303a3cef0f8694` |
| tokyo | dense-houses | Plain | None | Pass | Pass | 0.106 | 0.107 | Small houses remain distinct by the towers | tokyo-dense-houses-glb.png | `fcc706d27b35f21595a05073621f0178beab14d5149ac3679760b809e6f69af3` |
| tokyo | markings | Plain | None | Pass | Pass | 0.024 | 0.026 | Street continues under the raised tracks | tokyo-markings-glb.png | `e90ec4784b6a43c1742ae63b7c698e21736b0909af2d35c9942aae12f5ca7954` |
| tokyo | viaduct-edge | Plain | None | Pass | Pass | 0.086 | 0.089 | Piers follow the deck to the boundary | tokyo-viaduct-edge-glb.png | `434c207fd81e2f4480dce0e542f134b557edf5e85d1f494c95da71951895cbf5` |
| tokyo | seam-expressway | Plain | None | Pass | Pass | 0.085 | 0.086 | Crossing decks and canal have no seam | tokyo-seam-expressway-glb.png | `c3a009fa4e32bd9e249da233eecab0688399bbbd0c3cfca79d3183646f35e42d` |
| osaka | overview | Plain | None | Pass | Pass | 0.163 | 0.178 | Rivers and city extent align | osaka-overview-glb.png | `fdd7b03c98d11634856ee8b5470aba4477621e058f3d56e09a468a28fbdfffd3` |
| osaka | nakanoshima | Plain | None | Pass | Pass | 0.116 | 0.116 | Bridges cross both river arms | osaka-nakanoshima-glb.png | `9f814386ecaee3e7c5504ac42d02ce246ff93a6a9807aa1de195e2db141bd4bb` |
| osaka | castle-moats | Plain | None | Pass | Pass | 0.253 | 0.254 | Inner and outer moats remain open | osaka-castle-moats-glb.png | `b18d399898bce7025c7d544a6d81aacbf6e91cbc685f99d122706f1190537888` |
| osaka | dotonbori | Plain | None | Pass | Pass | 0.040 | 0.043 | Canal and street edges agree | osaka-dotonbori-glb.png | `1a4e1899023f524558ebfa808e459b97a6bb021689ba57ed04fdc96dc0f2ed58` |
| osaka | castle-walls | Plain | None | Pass | Pass | 0.489 | 0.488 | Fine edge differences along walls and ramps | osaka-castle-walls-glb.png | `8dfaac3a84366962e0df38b28bac092caf6df058417b1df1988c5ee80bc16eb6` |
| osaka | minatomachi | Plain | None | Pass | Pass | 0.020 | 0.020 | Branch above the street stays continuous | osaka-minatomachi-glb.png | `18b50a9368814c0ffbb1a593692a90c70dff810f3483410e8aefdad48805087c` |
| osaka | yodogawa-portal | Plain | None | Pass | Pass | 0.205 | 0.207 | Ramp descends beside the bridge | osaka-yodogawa-portal-glb.png | `eaeb9bcd1e4e84f5b895da2fe0a2bcd78dc3e55e5029ddf918f8e4733872b357` |
| osaka | nakanoshima-line | Plain | None | Pass | Pass | 0.176 | 0.175 | Piers and decks clear the water | osaka-nakanoshima-line-glb.png | `7304282633cfd6be529715cf1158832179209910a906984c8fb67402ae9a6dfa` |
| osaka | west-waterfront | Plain | None | Pass | Pass | 0.100 | 0.110 | Shoreline and port blocks agree | osaka-west-waterfront-glb.png | `4f8d28d7ea1921bbc335b1df76021f4a4df7e2283936fd26b1398309a17c97d3` |
| osaka | markings | Plain | None | Pass | Pass | 0.113 | 0.114 | Street and rail crossings stay distinct | osaka-markings-glb.png | `188fd036a1c593d9ca8fb54980aaccf232b61e9dd5f99823a3d5a4935b4c456f` |
| osaka | viaduct-edge | Plain | None | Pass | Pass | 0.004 | 0.007 | Support row stops with the deck | osaka-viaduct-edge-glb.png | `72a87b0b251a6868dd065c0837f686e413da562ef7e944da83d6aaeecfbd3bff` |
| osaka | seam-river | Plain | None | Pass | Pass | 0.081 | 0.083 | Both decks meet across the river | osaka-seam-river-glb.png | `1e799694a25d7a274455e09abd4a4cc0a759cbe1393aa0ecbe198e31d9e07baf` |
| kamikochi | overview | Plain | None | Pass | Pass | 0.070 | 0.070 | Valley and ridges match | kamikochi-overview-glb.png | `55884e0a585e293fc1af591417b8e0cf5a86b2acf9dfac246b38064717bf182c` |
| kamikochi | kappa-bridge | Plain | None | Pass | Pass | 0.135 | 0.135 | Bridge meets the river paths | kamikochi-kappa-bridge-glb.png | `0a2962abac55b81c311ebf73564fce7e4b4426ae711d70655b1d35c5672489b8` |
| kamikochi | taisho-pond | Plain | None | Pass | Pass | 0.063 | 0.062 | Pond outline follows the slope | kamikochi-taisho-pond-glb.png | `c65e15ca1afd3dcad433f9966d192c3ccf3fd545eda571e0e92dfc4b8c32f598` |
| kamikochi | forest-trails | Plain | None | Pass | Pass | 0.160 | 0.160 | Trails and river arms stay distinct | kamikochi-forest-trails-glb.png | `c0f88c2968932f4b62ccfb112841e03b37f9a85e61ef63a30226b170ee904253` |
| kamikochi | streams | Plain | None | Pass | Pass | 0.081 | 0.080 | Narrow branches follow the valley | kamikochi-streams-glb.png | `bbe681c3482b04d819130d85f8796fbea67db902a0549ed89bdfeeda0c00f30a` |
| kamikochi | slope-road | Plain | None | Pass | Pass | 0.294 | 0.294 | Fine differences along the cut edges | kamikochi-slope-road-glb.png | `15b852d7723377a7f1d7bacbd7589264b5d8dc6bdde22c3f3134bf0a6dfb9db9` |
| kamikochi | seam-switchback | Plain | None | Pass | Pass | 0.070 | 0.070 | Bends climb without a gap | kamikochi-seam-switchback-glb.png | `fccd91beaddb6472abae62960c774254686f5ea4cdc756c2b1b18aeacb0d6a67` |
| kamikochi | slope-corner | Plain | None | Pass | Pass | 0.056 | 0.056 | Slope and lake edge agree | kamikochi-slope-corner-glb.png | `6a8e38437ea3a6d2c21c11147b2ac7b6b6966995949ee483b7f656e2f04a5747` |
| boston | overview | Plain | None | Pass | Pass | 0.119 | 0.125 | Harbour islands and city extent agree | boston-overview-glb.png | `0db6e204a9dff46dec36a486e7fa680066391ac9c67202d575352bbe68c0fb67` |
| boston | financial-district | Plain | None | Pass | Pass | 0.459 | 0.477 | Fine differences along ramps beside towers | boston-financial-district-glb.png | `b4694012e36e4713a8c6dd6197f38ad262a328016bf7d6967c41507f34091b62` |
| boston | boston-common | Plain | None | Pass | Pass | 0.262 | 0.276 | Park paths and ponds stay open | boston-boston-common-glb.png | `cdf9de17dc1ec630809f5a9440c0252a3e5efabf637de15ae33844ef9f826c21` |
| boston | charles-river | Plain | None | Pass | Pass | 0.212 | 0.216 | River crossings reach the banks | boston-charles-river-glb.png | `ddb2ff2593726835874b4465092b82f26e911d2f4003a9d256a30b7386ba9e57` |
| boston | back-bay | Plain | None | Pass | Pass | 0.261 | 0.278 | Street grid and terraces remain distinct | boston-back-bay-glb.png | `3cc63464bc3cd58232e03b6bd626d47ab9d0728f07d139acba0a447dc09271ca` |
| boston | markings | Plain | None | Pass | Pass | 0.086 | 0.091 | Median continues through road segments | boston-markings-glb.png | `dd985873bea145a4e83c185e54576709863fb35f658a27a1fa6069e2e165bbb6` |
| boston | seam-river | Plain | None | Pass | Pass | 0.130 | 0.131 | Shore paths meet with no break | boston-seam-river-glb.png | `62a34dfb4a4bf060419f763521b6a1c479eb82ad4169621a72175d05aee532c7` |
| boston | seam-harbour | Plain | None | Pass | Pass | 0.222 | 0.224 | Pier edges differ slightly along the water | boston-seam-harbour-glb.png | `f270012b7bd3e805c02cca1c7d73cda1d46c04c21ca12b37423930a04c93f16a` |
| boston | hill-corner | Plain | None | Pass | Pass | 0.243 | 0.242 | Paths meet across the park slope | boston-hill-corner-glb.png | `ad82d7a599c582c28aecf5847292d0d231d52969bf65805c91f5f061c554a9fe` |

## Scope and untested cases

No named views were omitted. Blender, Unity and other desktop editors were not tested directly. Linux byte comparison remains postponed. No bake or viewer drawing rules changed. These comparisons cover the plain triangle scene. Procedural façades, vegetation, lane paint, atmospheric effects and the other viewer looks depend on the original map and viewer. No tests of those looks, motion, repeated screenshot identity or import back into a bake were made. Editing a mesh does not change the embedded input or rebuild adjoining surfaces.
