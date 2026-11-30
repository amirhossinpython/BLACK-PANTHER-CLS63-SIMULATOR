# Credits and licences

## Car model (used in the game)
- **Title:** "Mersedes CLS 63 | www.vecarz.com"
- **Author:** Nic (https://sketchfab.com/heynic)
- **Source:** https://sketchfab.com/3d-models/mersedes-cls-63-wwwvecarzcom-a5e6b676eb484211bf13d9fa48bb2c51
- **Licence:** Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0) - https://creativecommons.org/licenses/by-sa/4.0/
- **File in this project:** `assets/cars/cls63.glb` (the author's file, unmodified; the licence text is embedded in the file's metadata)

### Changes made to the model by this game (all at run time, the file itself is not edited)
The game loads `cls63.glb` with Babylon.js and then: re-scales it so the wheelbase is 2.95 m, rotates/centres it on the car origin,
merges the static parts per material, keeps each wheel and the steering wheel as separate moving parts, splits the rear lamp
part off so it can glow red when braking, refines the finish of five materials (PAINT: deep black clear coat; WHEELS_FACE: metallic rim finish; TIRES: matt black rubber; two
independent copies of GLASS: clearer window glass and red tail-lamp lenses), and adds environment reflections to the materials.
Geometry and textures are otherwise as authored.

### What CC BY-SA 4.0 means for you (summary, not legal advice)
- You must keep this attribution (author, title, source, licence, and a note of the changes above) when you share the game.
- If you distribute the model or an adaptation of it (this includes the game package that contains the adapted model), the
  model part must be shared under the same CC BY-SA 4.0 licence. Read the licence before publishing the game anywhere.
- Your own source code is separate from the model, but check the licence text for how it applies to your distribution.

## Other files in `assets/cars/` (NOT loaded by the game)
- `assets/cars/source/mersedes_cls63.glb` and the supplied zip: a different Sketchfab model "mersedes cls63" by
  DZST ALG STREET (https://sketchfab.com/hipohbb1), licence CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/),
  source https://sketchfab.com/3d-models/mersedes-cls63-16da1acd0ca741819a6d349fe6db1efc .
  Kept only because it was in the package you supplied; it is not used. Remove it before publishing if you do not want to ship it.

## Software
- Babylon.js (Apache-2.0) is loaded from the Babylon.js CDN.
