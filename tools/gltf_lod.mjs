import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplify, weld, prune, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [, , inp, out, ratio] = process.argv;
const doc = await io.read(inp);
await MeshoptSimplifier.ready;
await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: +ratio, error: 0.01, lockBorder: false }));
// texturas ficam no arquivo de alta (as de baixa usam as mesmas): remove imagens
for (const t of doc.getRoot().listTextures()) t.dispose();
await doc.transform(prune(), dedup());
await io.write(out, doc);
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) console.log(out.split('/').pop(), m.getName(), p.getAttribute('POSITION').getCount());
