"""Takes a photo of somebody who doesn't exist, with our own teeth in their mouth.

    node scripts/people/teeth.ts                                   # grow their teeth and gums first
    uv run --no-project --python 3.13 --with bpy==5.3.1 --with pillow --with scipy \\
        python scripts/people/photo.py coffee smile                # -> .work/coffee-smile.png

`--publish` also puts the photo where the browser tests take it from.

A photo comes with what a real one never has, the right answers: which tooth every pixel shows (`-teeth.png`, where a
pixel's value is the FDI number), and where the 68 face points and the camera are (`.json`).

Everything is in centimetres in the face's own frame: x to its left, y up, z forwards. Blender's z is up, so `flip`
turns a point just before it goes in.
"""

import argparse
import json
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image

import face
import hair
import skin

HERE = Path(__file__).parent
WORK = face.WORK
EXAMPLES = HERE.parents[1] / "e2e/fixtures/people"
#: Our jaw is drawn in millimetres, a little larger than the face model's own and with wide, friendly front teeth. This fits
#: it behind the lips, and gives the teeth the slimmer shape of real ones.
JAW_SCALE = np.array([0.088, 0.097, 0.092])
UPPER_EDGE = np.array([0.0, -3.50, 10.66])  # where the upper front teeth end
SHOTS = {
    # What the picture is centred on, how far away the phone is, and how much of the face it shows across.
    "smile": {"centre": (0, -3.55, 10.0), "distance": 30, "across": 9.0, "size": (1440, 1080)},
    "face": {"centre": (0, -0.6, 9.0), "distance": 44, "across": 16.5, "size": (1080, 1440)},
}
#: Where from, how large, how strong, and its colour.
LAMPS = [
    [(-42, 26, 46), (46, 62), 52_000, (1.0, 0.965, 0.92)],  # a window
    [(48, 2, 40), (50, 60), 13_000, (1.0, 0.90, 0.84)],  # what the room gives back
    [(8, -34, 34), (40, 30), 4_500, (1.0, 0.82, 0.74)],  # and a little from below
]


# --- Small helpers ------------------------------------------------------------------------------


def flip(v: np.ndarray) -> np.ndarray:
    return np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1).astype(np.float32)


def node(tree: bpy.types.NodeTree, kind: str, settings: dict | None = None, **inputs) -> bpy.types.Node:
    """Adds a shader node. An input can be a value or another node's output; `a_b` means the input "A B"."""
    n = tree.nodes.new(f"ShaderNode{kind}")
    for key, value in (settings or {}).items():
        setattr(n, key, value)
    for key, value in inputs.items():
        name = key.replace("_", " ")
        socket = n.inputs[int(name[2:])] if name.startswith("in") and name[2:].isdigit() else n.inputs[name.title()]
        if isinstance(value, bpy.types.NodeSocket):
            tree.links.new(value, socket)
        else:
            socket.default_value = value
    return n


def maths(tree: bpy.types.NodeTree, op: str, a, b=0.0, clamp: bool = False) -> bpy.types.NodeSocket:
    return node(tree, "Math", {"operation": op, "use_clamp": clamp}, in0=a, in1=b).outputs[0]


def between(tree: bpy.types.NodeTree, value, low: float, high: float) -> bpy.types.NodeSocket:
    """0 below `low`, 1 above `high` (or the other way round), smooth in between."""
    settings = {"interpolation_type": "SMOOTHSTEP", "clamp": True}
    if low < high:
        return node(tree, "MapRange", settings, in0=value, in1=low, in2=high).outputs[0]
    return maths(tree, "SUBTRACT", 1.0, between(tree, value, high, low))


def blend(tree: bpy.types.NodeTree, how_much, a, b) -> bpy.types.NodeSocket:
    n = tree.nodes.new("ShaderNodeMix")
    n.data_type = "RGBA"
    for index, value in ((0, how_much), (6, a), (7, b)):
        if isinstance(value, bpy.types.NodeSocket):
            tree.links.new(value, n.inputs[index])
        else:
            n.inputs[index].default_value = value if index == 0 else (*value[:3], 1)
    return n.outputs[2]


def material(name: str) -> tuple[bpy.types.Material, bpy.types.NodeTree, bpy.types.Node]:
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes["Principled BSDF"]
    shader.subsurface_method = "BURLEY"  # looks the same here as a random walk, in half the time
    return m, m.node_tree, shader


def plug(tree: bpy.types.NodeTree, shader: bpy.types.Node, **inputs):
    for key, value in inputs.items():
        socket = shader.inputs[key.replace("_", " ").title().replace("Ior", "IOR")]
        if isinstance(value, bpy.types.NodeSocket):
            tree.links.new(value, socket)
        else:
            socket.default_value = value


def noise(tree: bpy.types.NodeTree, where, scale, detail: float = 2) -> bpy.types.NodeSocket:
    if isinstance(scale, tuple):
        where = node(tree, "Mapping", {"vector_type": "POINT"}, vector=where, scale=scale).outputs[0]
        scale = 1.0
    return node(tree, "TexNoise", vector=where, scale=scale, detail=detail).outputs[0]


def bump(tree: bpy.types.NodeTree, height, depth: float, before=None) -> bpy.types.NodeSocket:
    n = node(tree, "Bump", height=height, distance=depth, strength=1.0)
    if before is not None:
        tree.links.new(before, n.inputs["Normal"])
    return n.outputs[0]


def mesh(name, points, corners, sizes, look, uv=None, extra=None, finer=0) -> bpy.types.Object:
    """`points` are Blender's. `extra` has more numbers for each point that the material can read by name."""
    used, corner = np.unique(corners, return_inverse=True)
    data = bpy.data.meshes.new(name)
    data.vertices.add(len(used))
    data.vertices.foreach_set("co", np.ascontiguousarray(points[used], np.float32).ravel())
    data.loops.add(len(corner))
    data.loops.foreach_set("vertex_index", corner.astype(np.int32).ravel())
    data.polygons.add(len(sizes))
    data.polygons.foreach_set("loop_start", np.concatenate([[0], np.cumsum(sizes)[:-1]]).astype(np.int32))
    if uv is not None:
        data.uv_layers.new(name="UVMap").uv.foreach_set("vector", uv.astype(np.float32).ravel())
    data.update(calc_edges=True)
    for key, values in (extra or {}).items():
        kind = "FLOAT_VECTOR" if values.ndim == 2 else "FLOAT"
        data.attributes.new(key, kind, "POINT").data.foreach_set("vector" if values.ndim == 2 else "value", values[used].astype(np.float32).ravel())
    data.shade_smooth()
    data.materials.append(look)
    thing = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(thing)
    if finer:
        rounder = thing.modifiers.new("rounder", "SUBSURF")
        rounder.levels = rounder.render_levels = finer
    return thing


def picture(name: str, pixels: np.ndarray) -> bpy.types.Image:
    tall, wide = pixels.shape[:2]
    image = bpy.data.images.new(name, wide, tall, float_buffer=True, is_data=True)
    image.pixels.foreach_set(np.concatenate([pixels, np.ones((tall, wide, 1), np.float32)], -1).ravel())
    image.pack()
    return image


def strands(name: str, hairs: np.ndarray, thick: float, look: bpy.types.Material, thin_tip: float = 0.25):
    count, steps, _ = hairs.shape
    data = bpy.data.hair_curves.new(name)
    data.add_curves([steps] * count)
    data.points.foreach_set("position", flip(hairs).ravel())
    data.points.foreach_set("radius", np.tile(np.linspace(1, thin_tip, steps) * thick, count).astype(np.float32))
    data.materials.append(look)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new(name, data))


# --- What things are made of ----------------------------------------------------------------------


def skin_look(colours: np.ndarray, kinds: np.ndarray, base: np.ndarray, painted: bool) -> bpy.types.Material:
    m, tree, shader = material("skin" if painted else "skin around")
    uv = node(tree, "UVMap").outputs[0]
    where = node(tree, "TexCoord").outputs["Object"]
    lips, shiny = 0.0, 0.0
    if painted:
        colour = node(tree, "TexImage", {"image": picture("colour", colours)}, vector=uv).outputs[0]
        split = node(tree, "SeparateColor", color=node(tree, "TexImage", {"image": picture("kinds", kinds)}, vector=uv).outputs[0])
        lips, shiny = split.outputs[0], split.outputs[1]
        plug(tree, shader, base_color=colour)
    else:
        plug(tree, shader, base_color=(*base, 1))
    pores = node(tree, "TexVoronoi", {"feature": "SMOOTH_F1"}, vector=where, scale=17.0).outputs[0]
    fine = noise(tree, where, 38.0, 4)
    height = maths(tree, "ADD", maths(tree, "MULTIPLY", pores, 0.9), maths(tree, "MULTIPLY", fine, 0.8))
    normal = bump(tree, height, 0.006)
    if painted:
        # Lips have no pores, but fine creases across them.
        creases = noise(tree, uv, (330.0, 34.0, 1.0), 3)
        soft = noise(tree, uv, (90.0, 60.0, 1.0), 2)
        lip_height = maths(tree, "ADD", creases, maths(tree, "MULTIPLY", soft, 0.8))
        both = node(tree, "Mix", {"data_type": "FLOAT"}, in0=lips, in2=height, in3=maths(tree, "MULTIPLY", lip_height, 1.6)).outputs[0]
        normal = bump(tree, both, 0.0065)
    rough = maths(tree, "SUBTRACT", maths(tree, "SUBTRACT", 0.56, maths(tree, "MULTIPLY", shiny, 0.14)), maths(tree, "MULTIPLY", lips, 0.20))
    plug(
        tree, shader, roughness=maths(tree, "ADD", rough, maths(tree, "MULTIPLY", fine, 0.08)), ior=1.42, normal=normal,
        subsurface_weight=1.0, subsurface_scale=0.17, subsurface_radius=(1.0, 0.36, 0.2), subsurface_anisotropy=0.7,
        coat_weight=maths(tree, "ADD", 0.05, maths(tree, "MULTIPLY", lips, 0.22)), coat_roughness=0.28, sheen_weight=0.06,
    )  # fmt: skip
    return m


def flesh_look(name: str, colour: tuple[float, float, float], wet: float = 0.8) -> bpy.types.Material:
    m, tree, shader = material(name)
    where = node(tree, "TexCoord").outputs["Object"]
    normal = bump(tree, noise(tree, where, 9.0, 4), 0.02)
    plug(
        tree, shader, base_color=(*colour, 1), roughness=0.4, normal=normal, coat_weight=wet, coat_roughness=0.1,
        subsurface_weight=1.0, subsurface_scale=0.2, subsurface_radius=(1.0, 0.3, 0.2),
    )  # fmt: skip
    return m


def gum_look() -> bpy.types.Material:
    """Gums from what each point knows about itself: how far it is from the teeth, how sore and how pigmented."""
    m, tree, shader = material("gum")
    where = node(tree, "TexCoord").outputs["Object"]
    colour = node(tree, "Attribute", {"attribute_name": "colour"}).outputs[1]
    firm = node(tree, "Attribute", {"attribute_name": "firm"}).outputs[2]
    vessels = between(tree, noise(tree, where, (14.0, 14.0, 5.0), 5), 0.46, 0.62)
    colour = blend(tree, maths(tree, "MULTIPLY", vessels, 0.22), colour, (0.42, 0.07, 0.08))
    orange_peel = node(tree, "TexVoronoi", {"feature": "SMOOTH_F1"}, vector=where, scale=11.0).outputs[0]
    swell = noise(tree, where, 5.0, 3)
    normal = bump(tree, maths(tree, "ADD", maths(tree, "MULTIPLY", orange_peel, firm), swell), 0.010)
    plug(
        tree, shader, base_color=colour, roughness=0.36, normal=normal, coat_weight=0.85, coat_roughness=0.09, ior=1.4,
        subsurface_weight=1.0, subsurface_scale=0.12, subsurface_radius=(1.0, 0.35, 0.3),
    )  # fmt: skip
    return m


def tooth_look(mouth: dict, holes: list) -> bpy.types.Material:
    """Enamel. Its colour is worked out per point; coffee, plaque and holes come on top in finer grain than the points."""
    m, tree, shader = material("tooth")
    where = node(tree, "TexCoord").outputs["Object"]  # millimetres, in the tooth's own frame
    colour = node(tree, "Attribute", {"attribute_name": "colour"}).outputs[1]
    bare = node(tree, "Attribute", {"attribute_name": "bare"}).outputs[2]
    hidden = node(tree, "Attribute", {"attribute_name": "shade"}).outputs[2]
    grain = noise(tree, where, (1.1, 0.5, 1.1), 4)
    speck = noise(tree, where, 3.2, 4)

    # Coffee settles along the gum, between teeth and in faint upright streaks.
    streaks = between(tree, noise(tree, where, (2.6, 0.22, 2.6), 3), 0.42, 0.72)
    settled = maths(tree, "ADD", maths(tree, "MULTIPLY", between(tree, bare, 3.4, 0.0), 0.75), maths(tree, "MULTIPLY", hidden, 0.9))
    coffee = maths(tree, "ADD", maths(tree, "MULTIPLY", settled, maths(tree, "ADD", 0.45, grain)), maths(tree, "MULTIPLY", streaks, 0.12))
    coffee = maths(tree, "MULTIPLY", coffee, mouth["coffee"], clamp=True)
    colour = blend(tree, maths(tree, "MULTIPLY", coffee, 0.62), colour, (0.36, 0.17, 0.06))

    # Plaque: a dull cream film at the gum's edge.
    edge = maths(tree, "ADD", bare, maths(tree, "MULTIPLY", speck, -2.2))
    plaque = maths(tree, "MULTIPLY", between(tree, edge, 0.9, -0.9), mouth["plaque"] * 1.3, clamp=True)
    colour = blend(tree, maths(tree, "MULTIPLY", plaque, 0.8), colour, (0.66, 0.50, 0.22))

    # A hole: dark in the middle, chalky around it.
    pit = 0.0
    for x, y, wide in holes:
        spot = node(tree, "VectorMath", {"operation": "DISTANCE"}, in0=node(tree, "Mapping", vector=where, scale=(1, 1, 0)).outputs[0], in1=(x, y, 0)).outputs[1]
        ragged = maths(tree, "ADD", spot, maths(tree, "MULTIPLY", maths(tree, "SUBTRACT", speck, 0.5), wide * 0.9))
        front = between(tree, node(tree, "SeparateXYZ", vector=where).outputs[2], -0.5, 0.5)
        chalk = maths(tree, "MULTIPLY", between(tree, ragged, wide * 1.45, wide * 0.8), front)
        dark = maths(tree, "MULTIPLY", between(tree, ragged, wide * 0.95, wide * 0.45), front)
        colour = blend(tree, maths(tree, "MULTIPLY", chalk, 0.75), colour, (0.42, 0.21, 0.07))
        colour = blend(tree, dark, colour, (0.035, 0.014, 0.008))
        pit = maths(tree, "ADD", pit, dark)

    # Faint waves across the enamel break up the reflection of the window.
    waves = noise(tree, where, (0.35, 2.4, 0.35), 2)
    normal = bump(tree, maths(tree, "ADD", waves, maths(tree, "MULTIPLY", grain, 0.8)), 0.0035)
    normal = bump(tree, maths(tree, "MULTIPLY", plaque, speck), 0.02, normal)
    if holes:
        normal = bump(tree, maths(tree, "MULTIPLY", pit, -1.0), 0.06, normal)
    dull = maths(tree, "MAXIMUM", plaque, pit)
    plug(
        tree, shader, base_color=colour, roughness=maths(tree, "ADD", 0.30, maths(tree, "MULTIPLY", dull, 0.4)), ior=1.55, normal=normal,
        coat_weight=maths(tree, "SUBTRACT", 0.55, maths(tree, "MULTIPLY", dull, 0.5)), coat_roughness=0.07,
        subsurface_weight=1.0, subsurface_scale=0.07, subsurface_radius=(1.0, 0.82, 0.62), subsurface_anisotropy=0.3,
    )  # fmt: skip
    return m


def eye_look(centre: np.ndarray, gaze: np.ndarray, iris: tuple[float, float, float]) -> bpy.types.Material:
    """White, iris and pupil by the angle from where the eye looks."""
    m, tree, shader = material("eye")
    where = node(tree, "TexCoord").outputs["Object"]
    out = node(tree, "VectorMath", {"operation": "NORMALIZE"}, in0=node(tree, "VectorMath", {"operation": "SUBTRACT"}, in0=where, in1=tuple(flip(centre))).outputs[0]).outputs[0]
    facing = node(tree, "VectorMath", {"operation": "DOT_PRODUCT"}, in0=out, in1=tuple(flip(gaze))).outputs[1]
    angle = maths(tree, "MULTIPLY", node(tree, "Math", {"operation": "ARCCOSINE"}, in0=facing).outputs[0], 180 / math.pi)
    fibres = noise(tree, out, 26.0, 5)
    veins = between(tree, noise(tree, out, (9.0, 30.0, 30.0), 6), 0.56, 0.66)
    white = blend(tree, maths(tree, "MULTIPLY", veins, 0.18), (0.72, 0.66, 0.60), (0.55, 0.2, 0.16))
    inner = blend(tree, between(tree, fibres, 0.35, 0.7), tuple(c * 0.4 for c in iris), tuple(min(1, c * 1.3) for c in iris))
    inner = blend(tree, between(tree, angle, 17.0, 27.0), inner, tuple(c * 0.25 for c in iris))
    colour = blend(tree, between(tree, angle, 28.4, 25.6), white, inner)
    colour = blend(tree, between(tree, angle, 9.8, 8.6), colour, (0.004, 0.004, 0.004))
    plug(
        tree, shader, base_color=colour, roughness=0.35, coat_weight=1.0, coat_roughness=0.015, coat_IOR=1.45,
        subsurface_weight=0.4, subsurface_scale=0.1,
    )  # fmt: skip
    return m


def hair_look(melanin: float, red: float = 0.3) -> bpy.types.Material:
    m = bpy.data.materials.new("hair")
    m.use_nodes = True
    tree = m.node_tree
    tree.nodes.clear()
    strand = node(tree, "BsdfHairPrincipled", {"model": "CHIANG", "parametrization": "MELANIN"})
    strand.inputs["Melanin"].default_value, strand.inputs["Melanin Redness"].default_value = melanin, red
    strand.inputs["Roughness"].default_value, strand.inputs["Random Color"].default_value = 0.35, 0.2
    tree.links.new(strand.outputs[0], tree.nodes.new("ShaderNodeOutputMaterial").inputs[0])
    return m


# --- The mouth --------------------------------------------------------------------------------------


def lab(light: np.ndarray, red: np.ndarray, yellow: np.ndarray) -> np.ndarray:
    """CIE Lab, the way dentists measure shades, to linear RGB."""
    y = (light + 16) / 116
    xyz = np.stack([y + red / 500, y, y - yellow / 200], -1)
    xyz = np.where(xyz > 6 / 29, xyz**3, 3 * (6 / 29) ** 2 * (xyz - 4 / 29)) * [0.9505, 1.0, 1.089]
    return np.clip(xyz @ np.array([[3.2406, -0.9689, 0.0557], [-1.5372, 1.8758, -0.2040], [-0.4986, 0.0415, 1.0570]]), 0.001, 1)


def enamel(tooth: dict, height: np.ndarray, shade: np.ndarray, mouth: dict) -> np.ndarray:
    """A tooth is yellower at its neck and bluer and darker at its edge. Eye teeth are always a little darker."""
    front = tooth["kind"] == "incisor"
    kind = {"incisor": 0, "canine": 1, "premolar": 0.5, "molar": 0.6}[tooth["kind"]]
    neck = np.exp(-((np.maximum(height, 0) / 0.30) ** 2))
    edge = np.clip((height - 0.80) / 0.20, 0, 1) ** 1.4 * (1 if front else 0.3)
    light = mouth["lightness"] - 4.0 * kind - 5.0 * neck - 7.0 * edge - 9.0 * shade
    yellow = mouth["yellow"] + 3.5 * kind + 6.0 * neck - 8.0 * edge + 4.0 * shade
    red = 2.4 + 0.10 * mouth["yellow"] + 2.0 * neck - 1.8 * edge + 2.5 * shade
    return lab(light, red, yellow)


def jaw_motion(open_: float) -> tuple[np.ndarray, np.ndarray]:
    """How far the face model's own lower teeth turn and move when the mouth opens, for ours to follow."""
    still = face.shape({})[19247:21451]
    moved = face.shape({"jawOpen": open_})[19247:21451]
    a, b = still.mean(0), moved.mean(0)
    u, _, vt = np.linalg.svd((still - a).T @ (moved - b))
    turn = vt.T @ np.diag([1, 1, np.sign(np.linalg.det(vt.T @ u.T))]) @ u.T
    return turn, b - turn @ a


def jaw_matrix(jaw: str, open_: float, shift: np.ndarray) -> np.ndarray:
    """From the arch's own frame (mm) to the face (cm)."""
    m = np.eye(4)
    m[:3, :3] = np.diag([-1, -1, 1]) if jaw == "upper" else np.eye(3)
    m[2, 3] = 5
    m[:3] *= JAW_SCALE[:, None]
    m[:3, 3] += UPPER_EDGE - [0, 0, 27.2 * JAW_SCALE[2]] + shift
    if jaw == "lower":
        # Closed, the upper front teeth cover the edge of the lower ones.
        m[1, 3] += 0.17
        turn = np.eye(4)
        turn[:3, :3], turn[:3, 3] = jaw_motion(open_)
        m = turn @ m
    return m


def tooth_matrix(tooth: dict) -> np.ndarray:
    lean = math.radians(tooth["lean"])
    tip = np.array([[1, 0, 0], [0, math.cos(lean), -math.sin(lean)], [0, math.sin(lean), math.cos(lean)]])
    m = np.eye(4)
    m[:3, :3] = np.stack([tooth["along"], [0, 1, 0], tooth["out"]], 1) @ tip
    m[:3, 3] = tooth["neck"]
    return m


def fill_mouth(name: str, person: dict, shift: np.ndarray) -> dict[int, bpy.types.Object]:
    grown = json.loads((WORK / f"{name}.mouth.json").read_text())
    mouth, open_ = person["teeth"], person["expression"].get("jawOpen", 0)
    arches = {jaw: jaw_matrix(jaw, open_, shift) for jaw in ("upper", "lower")}
    axes = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], float)  # the same turn as `flip`
    plain = tooth_look(mouth, [])
    teeth = {}
    for tooth in grown["teeth"]:
        points = np.array(tooth["positions"], np.float32).reshape(-1, 3)
        corners = np.array(tooth["indices"], np.int32)
        height, shade = np.array(tooth["heights"], np.float32), np.array(tooth["shade"], np.float32)
        holes = mouth.get("decay", {}).get(str(tooth["fdi"]))
        look = tooth_look(mouth, [(holes[0] * tooth["width"] / 2 * tooth["distal"], holes[1] * tooth["crown"], holes[2])]) if holes else plain
        extra = {"colour": enamel(tooth, height, shade, mouth), "bare": np.array(tooth["bare"], np.float32), "shade": shade}
        thing = mesh(f"tooth {tooth['fdi']}", points, corners, np.full(len(corners) // 3, 3), look, extra=extra)
        thing.matrix_world = Matrix((axes @ arches[tooth["jaw"]] @ tooth_matrix(tooth)).tolist())
        teeth[tooth["fdi"]] = thing
    for gum in grown["gums"]:
        points = np.array(gum["positions"], np.float32).reshape(-1, 3)
        corners = np.array(gum["indices"], np.int32).reshape(-1, 3)
        # The jaw model's gums are thicker than a face has room for: below this they would come out through the chin.
        corners = corners[(points[corners][:, :, 1] > (-11.8 if gum["jaw"] == "lower" else -16)).all(1)].ravel()
        necks = [t for t in grown["teeth"] if t["jaw"] == gum["jaw"]]
        above = np.full(len(points), 99.0)  # how far a point is from the gum's edge, down towards the roots
        sore = np.zeros(len(points))
        for t in necks:
            gone = points - np.array(t["neck"])
            aside = gone @ np.array(t["along"])
            near = np.exp(-((aside / (t["width"] * 0.55)) ** 2))
            above = np.where(np.abs(aside) < t["width"] * 0.6, np.minimum(above, 1.6 - gone[:, 1]), above)
            sore = np.maximum(sore, near * mouth.get("sore", {}).get(str(t["fdi"]), 0) * np.exp(-((np.clip(-gone[:, 1] - 0, 0, None) / 4.0) ** 2)))
        above = np.clip(above, 0, 12)
        loose = np.clip((above - 6) / 4, 0, 1)  # further from the teeth it's redder and softer
        pink = np.array([0.60, 0.215, 0.20])
        colour = pink * (1 - loose[:, None]) + np.array([0.52, 0.12, 0.12]) * loose[:, None]
        colour = colour * (1 - sore[:, None]) + np.array([0.43, 0.035, 0.05]) * sore[:, None]
        brown = person["skin"]["pigment"]
        patch = np.sin(points[:, 0] * 0.9 + 1.7) * np.sin(points[:, 0] * 0.37) + 0.4 * np.sin(points[:, 1] * 1.3)
        patch = np.clip(patch - 0.2, 0, 1) * np.clip((above - 2) / 3, 0, 1) * np.clip(brown - 0.6, 0, 1) * 0.75
        colour = colour * (1 - patch[:, None]) + np.array([0.20, 0.075, 0.055]) * patch[:, None]
        # Sore gums swell towards you.
        middle = np.array([0, 0, -8.0])
        outwards = hair.unit((points - middle) * [1, 0, 1])
        points = points + (outwards * 0.55 + np.array([0, 0.35, 0])) * sore[:, None]
        whole = (axes @ arches[gum["jaw"]])
        placed = points @ whole[:3, :3].T + whole[:3, 3]
        extra = {"colour": colour, "firm": 1 - np.maximum(loose, sore)}
        mesh(f"gum {gum['jaw']}", placed, corners, np.full(len(corners) // 3, 3), gum_look(), extra=extra)
    return teeth


# --- Taking the photo ---------------------------------------------------------------------------------


def look_at(thing: bpy.types.Object, spot: np.ndarray):
    thing.rotation_euler = (Vector(flip(spot)) - thing.location).to_track_quat("-Z", "Y").to_euler()


def lamp(at: tuple, size: tuple[float, float], power: float, colour: tuple, towards: np.ndarray):
    data = bpy.data.lights.new("lamp", "AREA")
    data.shape, data.size, data.size_y = "RECTANGLE", *size
    data.energy, data.color = power, colour
    thing = bpy.data.objects.new("lamp", data)
    bpy.context.scene.collection.objects.link(thing)
    thing.location = flip(np.array(at, float))
    look_at(thing, towards)


def room(wall: tuple, bright: float = 0.55):
    """A pale wall behind, and a soft room all around that the skin and eyes reflect."""
    world = bpy.context.scene.world = bpy.data.worlds.new("room")
    world.use_nodes = True
    tree = world.node_tree
    way = node(tree, "SeparateXYZ", vector=node(tree, "TexCoord").outputs["Generated"])
    sky = blend(tree, between(tree, way.outputs[2], -0.6, 0.9), (0.30, 0.22, 0.19), (0.95, 0.92, 0.90))
    tree.links.new(sky, tree.nodes["Background"].inputs[0])
    tree.nodes["Background"].inputs[1].default_value = bright
    m, wall_tree, shader = material("wall")
    where = node(wall_tree, "TexCoord").outputs["Object"]
    plug(wall_tree, shader, base_color=blend(wall_tree, between(wall_tree, noise(wall_tree, where, 0.03, 1), 0.3, 0.7), wall, tuple(c * 0.8 for c in wall)), roughness=0.9)
    square = np.array([[-150, -150, -45], [150, -150, -45], [150, 150, -45], [-150, 150, -45]], float)
    mesh("wall", flip(square), np.arange(4), np.array([4]), m)


def camera(shot: dict, turn: tuple[float, float, float], centre: np.ndarray) -> bpy.types.Object:
    """The phone. `turn` is how the head is turned, nodded and tilted (degrees), done by moving the phone around it."""
    yaw, pitch, roll = (math.radians(a) for a in turn)
    way = np.array([math.sin(yaw) * math.cos(pitch), math.sin(pitch), math.cos(yaw) * math.cos(pitch)])
    data = bpy.data.cameras.new("phone")
    thing = bpy.data.objects.new("phone", data)
    scene = bpy.context.scene
    scene.collection.objects.link(thing)
    scene.camera = thing
    thing.location = flip(centre + way * shot["distance"])
    look_at(thing, centre)
    thing.rotation_euler = (thing.rotation_euler.to_matrix() @ Matrix.Rotation(roll, 3, "Z")).to_euler()
    data.sensor_fit = "HORIZONTAL"
    data.angle = 2 * math.atan(shot["across"] / 2 / shot["distance"])
    data.dof.use_dof = True
    data.dof.focus_distance = shot["distance"] - 1.0
    data.dof.aperture_fstop = data.lens * 1e-3 / (2 * 0.11)  # a phone's lens is about 2 mm wide
    return thing


def on_photo(points: np.ndarray) -> np.ndarray:
    """Pixel positions of some points of the face."""
    from bpy_extras.object_utils import world_to_camera_view

    scene = bpy.context.scene
    wide, tall = scene.render.resolution_x, scene.render.resolution_y
    seen = [world_to_camera_view(scene, scene.camera, Vector(p)) for p in flip(points)]
    return np.array([[p[0] * wide, (1 - p[1]) * tall] for p in seen]).round(2)


def render(path: Path, samples: int, exposure: float):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "METAL", "HIP", "NONE"):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        for device in prefs.devices:
            device.use = device.type == kind
        if kind == "NONE" or any(d.use for d in prefs.devices):
            break
    scene.cycles.device = "CPU" if kind == "NONE" else "GPU"
    scene.cycles.samples = samples
    scene.cycles.adaptive_threshold = 0.04
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPTIX" if kind == "OPTIX" else "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 5
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = exposure
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def render_answers(path: Path, teeth: dict[int, bpy.types.Object]):
    """The same view again, with every tooth a flat colour that is its number and everything else black."""
    scene = bpy.context.scene

    def flat(value: float) -> bpy.types.Material:
        m = bpy.data.materials.new("flat")
        m.use_nodes = True
        m.node_tree.nodes.clear()
        light = node(m.node_tree, "Emission", color=(value, value, value, 1), strength=1.0)
        m.node_tree.links.new(light.outputs[0], m.node_tree.nodes.new("ShaderNodeOutputMaterial").inputs[0])
        return m

    black = flat(0)
    numbers = {thing.name: flat(fdi / 255) for fdi, thing in teeth.items()}
    for thing in scene.objects:
        if thing.type in ("MESH", "CURVES"):
            thing.data.materials.clear()
            thing.data.materials.append(numbers.get(thing.name, black))
        elif thing.type == "LIGHT":
            thing.hide_render = True
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0
    scene.camera.data.dof.use_dof = False
    scene.cycles.samples, scene.cycles.use_denoising, scene.cycles.use_adaptive_sampling = 1, False, False
    scene.cycles.pixel_filter_type = "BOX"
    scene.view_settings.view_transform, scene.view_settings.look, scene.view_settings.exposure = "Raw", "None", 0
    scene.render.image_settings.color_mode = "BW"
    scene.render.dither_intensity = 0  # it would sprinkle neighbouring numbers over every tooth
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    if strays := set(np.unique(np.asarray(Image.open(path)))) - {0, *teeth}:
        raise ValueError(f"{path.name} names teeth that aren't in this mouth: {sorted(strays)}")


def publish(photo: Path, name: str):
    """As big as the API keeps a photo, so that it says the same about this copy."""
    with Image.open(photo) as image:
        image.convert("RGB").resize((1280, 960), Image.Resampling.LANCZOS).save(EXAMPLES / f"{name}.webp", quality=88, method=6)


def take(name: str, shot_name: str, draft: bool = False, out: Path = WORK, person: dict | None = None):
    """`person` is somebody who isn't in people.json. They may bring `lamps`, `samples` and a `seed` of their own."""
    person = person or json.loads((HERE / "people.json").read_text())[name]
    seed = person.get("seed", sum(map(ord, name)))
    rng = np.random.default_rng(seed)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    shot = {**SHOTS[shot_name], **person.get(shot_name, {})}
    scale = 0.45 if draft else 1
    scene.render.resolution_x, scene.render.resolution_y = (int(s * scale) for s in shot["size"])

    points = face.shape({**person["face"], **person["expression"]})
    parts = face.parts()
    spots = points[face.LANDMARKS]
    skin_part = parts["face"]
    on_texture = dict(zip(skin_part.points.tolist(), (skin_part.uv % 1).tolist(), strict=True))
    marks = np.array([on_texture.get(i, (0.5, 0.5)) for i in face.LANDMARKS])
    colours, kinds = skin.paint(person["skin"], marks, seed)
    base = skin.colour(np.array(person["skin"]["pigment"]), np.array(person["skin"]["blood"]))

    painted = skin_look(colours, kinds, base, True)
    plain = skin_look(colours, kinds, base, False)
    inside = flesh_look("inside", (0.36, 0.07, 0.07))
    for part, look in (("face", painted), ("head", plain), ("socket", inside), ("lids", flesh_look("lids", (0.62, 0.27, 0.22), 0.5))):
        p = parts[part]
        mesh(part, flip(points), p.points, p.sizes, look, uv=p.uv % 1, finer=1 if draft else 2)
    if person["expression"].get("jawOpen", 0) > 0.06:  # further open, and you see the tongue
        p = parts["tongue"]
        mesh("tongue", flip(points), p.points, p.sizes, flesh_look("tongue", (0.50, 0.15, 0.15)), finer=1)

    # The mouth sits where this face's own upper teeth would be.
    own = points[17039:19247].mean(0) - face.shape({})[17039:19247].mean(0)
    teeth = fill_mouth(name, person, own)

    turn = person.get("turn", [4, 2, -2])
    centre = np.array(shot["centre"], float) + own
    phone = camera(shot, turn, centre)
    way = np.array([phone.location[0], phone.location[2], -phone.location[1]])
    for side in ("eye_l", "eye_r"):
        p = parts[side]
        ball = points[np.unique(p.points)]
        middle = (ball.min(0) + ball.max(0)) / 2
        # Two shells: the outer one is the last in the list, and it's enough for a photo.
        first = 21451 if side == "eye_l" else 23021
        outer = np.repeat(np.add.reduceat(p.points - first, np.concatenate([[0], np.cumsum(p.sizes)[:-1]])) / p.sizes >= 800, p.sizes)
        keep = np.repeat(True, len(p.points)) if outer.all() or not outer.any() else outer
        sizes = p.sizes[keep[np.concatenate([[0], np.cumsum(p.sizes)[:-1]])]]
        gaze = hair.unit(way - middle)
        mesh(side, flip(points), p.points[keep], sizes, eye_look(middle, gaze, tuple(person.get("iris", [0.09, 0.035, 0.014]))), finer=1)

    dark = hair_look(person.get("melanin", 0.93))
    ground = hair.Skin(points, skin_part.points, skin_part.sizes, skin_part.uv)
    strands("brows", hair.brows(rng, ground, spots, thick=person.get("brows", 1.0)), 0.0042, dark)
    for first in (25351, 26035):
        strands("lashes", hair.lashes(rng, points, first), 0.0046, dark, 0.1)
    if person["skin"]["beard"]:
        strands("beard", hair.beard(rng, ground, kinds[..., 2], person["skin"]["beard"]), 0.0031, dark, 0.6)

    for one in person.get("lamps", LAMPS):
        lamp(*one, centre)
    room(tuple(person.get("wall", [0.62, 0.42, 0.38])), person.get("room", 0.55))

    stem = f"{name}-{shot_name}"
    render(out / f"{stem}.png", 48 if draft else person.get("samples", 112), person.get("exposure", 0.0))
    answers = {
        "size": [scene.render.resolution_x, scene.render.resolution_y],
        "turn": turn,
        "points": on_photo(spots).tolist(),
        "mm_per_pixel": round(shot["across"] * 10 / scene.render.resolution_x, 4),
    }
    (out / f"{stem}.json").write_text(json.dumps(answers))
    if not draft:
        render_answers(out / f"{stem}-teeth.png", teeth)


if __name__ == "__main__":
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument("person")
    ask.add_argument("shot", choices=SHOTS)
    ask.add_argument("--draft", action="store_true", help="small and quick")
    ask.add_argument("--publish", action="store_true", help="also use it in the browser tests")
    ask.add_argument("--out", type=Path, default=WORK)
    asked = ask.parse_args()
    if asked.publish and (asked.draft or asked.shot != "smile"):
        ask.error("only a full-size photo of the smile can go into the app")
    take(asked.person, asked.shot, asked.draft, asked.out)
    if asked.publish:
        publish(asked.out / f"{asked.person}-{asked.shot}.png", asked.person)
