import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, textureCompress, resample, weld } from '@gltf-transform/functions';
import sharp from 'sharp';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [, , mode, inp, out] = process.argv;
const doc = await io.read(inp);
const root = doc.getRoot();
if (mode === 'anim') {
  const keep = new Set(['Idle_Loop', 'Idle_Talking_Loop', 'Walk_Loop', 'Walk_Formal_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Death01', 'Hit_Head', 'Hit_Chest', 'Pistol_Idle_Loop', 'Crouch_Idle_Loop', 'Sitting_Idle_Loop']);
  for (const a of root.listAnimations()) if (!keep.has(a.getName())) a.dispose();
  for (const n of root.listNodes()) if (n.getMesh()) { n.getMesh().dispose(); n.setSkin(null); }
  for (const m of root.listMaterials()) m.dispose();
  for (const t of root.listTextures()) t.dispose();
  await doc.transform(resample(), prune({ keepLeaves: true }), dedup());
} else {
  await doc.transform(dedup(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [1024, 1024], quality: 88 }), prune());
}
await io.write(out, doc);
console.log(out, root.listAnimations().map((a) => a.getName()).join(','));
