"""Cuts Google Magenta's arbitrary style transfer model into the part that paints (served as `painter.onnx`) and
the part that reads a painting (run here, once per painting), and writes what the app needs.

    pip install onnx onnxruntime pillow numpy
    python scripts/models/make-painter.py --magenta style_transfer.onnx --paintings DIR --painter painter.onnx

`style_transfer.onnx`: huggingface.co/nkyygitt/magenta-style-transfer-onnx (revision f47bce25, Apache-2.0).
DIR holds starry.jpg, wave.jpg, scream.jpg and klimt.jpg (public domain works; see licenses/paintings.md).
Run from the app root: it writes public/styles/<name>.{bin,webp} and src/style/painter-inputs.ts.
"""

import argparse
import hashlib
import os

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto as T
from onnx import helper as h
from onnx import numpy_helper as nh
from PIL import Image

SOURCE_SHA256 = "e2ab8d62713c150060cbd4cfde0dcd5ee5da19271351e8b405d376eaad0c8c33"
PAINTINGS = ("starry", "wave", "scream", "klimt")
BOTTLENECK = "StatefulPartitionedCall/bottleneck/Mean:0"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--magenta", required=True)
    p.add_argument("--paintings", required=True)
    p.add_argument("--painter", required=True)
    args = p.parse_args()

    with open(args.magenta, "rb") as f:
        if hashlib.sha256(f.read()).hexdigest() != SOURCE_SHA256:
            raise SystemExit("make-painter: not the pinned source model")
    model = onnx.load(args.magenta)
    g = model.graph
    init = {i.name for i in g.initializer}
    prod = {o: n for n in g.node for o in n.output}
    vector = next(n for n in g.node if n.op_type == "Reshape" and n.input[0] == BOTTLENECK).output[0]
    params = [n.output[0] for n in g.node if n.op_type == "Conv" and n.input[0] == vector]

    def cut(outputs, stops):
        need, todo = set(), list(outputs)
        while todo:
            x = todo.pop()
            if x in need:
                continue
            need.add(x)
            if x in stops or x in init or x not in prod:
                continue
            todo += [i for i in prod[x].input if i]
        nodes = [n for n in g.node if any(o in need and o not in stops for o in n.output)]
        used = {i for n in nodes for i in n.input}
        return nodes, [i for i in g.initializer if i.name in used]

    floats = lambda name, shape: h.make_tensor_value_info(name, T.FLOAT, shape)

    # the part that reads a painting: 256 x 256 picture -> 86 vectors
    nodes, inits = cut(params, set())
    reader = h.make_model(h.make_graph(nodes, "reader", [floats("style", [1, 256, 256, 3])], [floats(x, None) for x in params], inits),
                          opset_imports=model.opset_import, ir_version=8)
    read = ort.InferenceSession(reader.SerializeToString(), providers=["CPUExecutionProvider"])

    # the part that paints: inputs renamed to style_<i>, weights stored as float16 and cast on load
    nodes, inits = cut([g.output[0].name], set(params))
    names = {x: f"style_{i}" for i, x in enumerate(params)}
    renamed = []
    for n in nodes:
        m = onnx.NodeProto()
        m.CopyFrom(n)
        m.input[:] = [names.get(i, i) for i in m.input]
        renamed.append(m)
    casts, stored = [], []
    for t in inits:
        a = nh.to_array(t)
        if a.dtype == np.float32 and a.size > 64:
            stored.append(nh.from_array(a.astype(np.float16), t.name + "_h"))
            casts.append(h.make_node("Cast", [t.name + "_h"], [t.name], to=T.FLOAT))
        else:
            stored.append(t)

    sizes, vectors = None, {}
    for name in PAINTINGS:
        im = Image.open(os.path.join(args.paintings, f"{name}.jpg")).convert("RGB")
        side = min(im.size)
        im = im.crop(((im.width - side) // 2, (im.height - side) // 2, (im.width + side) // 2, (im.height + side) // 2))
        out = read.run(None, {"style": np.asarray(im.resize((256, 256), Image.LANCZOS), np.float32)[None] / 255})
        sizes = [x.size for x in out]
        vectors[name] = np.concatenate([x.ravel() for x in out]).astype("<f4")
        vectors[name].tofile(f"public/styles/{name}.bin")
        im.resize((160, 160), Image.LANCZOS).save(f"public/styles/{name}.webp", quality=80, method=6)

    inputs = [floats("content", [1, "h", "w", 3])] + [floats(f"style_{i}", [1, n, 1, 1]) for i, n in enumerate(sizes)]
    painter = h.make_model(h.make_graph(casts + renamed, "painter", inputs, [floats(g.output[0].name, None)], stored),
                           opset_imports=model.opset_import, ir_version=8)
    onnx.save(painter, args.painter)

    with open("src/style/painter-inputs.ts", "w", newline="\n") as f:
        f.write("// Written by scripts/models/make-painter.py: the length of each `style_<i>` input of painter.onnx, in order.\n")
        f.write(f"export const PAINTER_INPUTS: readonly number[] = [{', '.join(map(str, sizes))}];\n")
    print("painter", os.path.getsize(args.painter), "bytes;", len(sizes), "inputs,", sum(sizes), "numbers per painting")


if __name__ == "__main__":
    main()
