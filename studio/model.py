"""Translate the Studio editing model to and from the C++ engine's .geom format."""

import math


ARITY = {"line": 4, "arc": 5, "circle": 4}
CONTROLS = {"spacing", "refine", "layers", "ghost_layers"}


def number(value):
    if isinstance(value, bool):
        raise ValueError("需要有限数值")
    try:
        result = float(value)
    except (TypeError, ValueError, OverflowError):
        raise ValueError(f"无效数值 {value!r}") from None
    if not math.isfinite(result):
        raise ValueError("参数必须是有限数值")
    return result


def integer(value):
    if isinstance(value, bool) or not str(value).isascii() or not str(value).isdecimal():
        raise ValueError(f"无效的非负整数 {value!r}")
    result = int(value)
    if result > 2_147_483_647:
        raise ValueError("整数超出生成器支持的范围")
    return result


def token(value):
    if (not isinstance(value, str) or not value or "#" in value
            or any(ch.isspace() or not ch.isprintable() for ch in value)):
        raise ValueError("标签和环名必须是非空单词，不能包含空白、控制字符或 #")
    return value


def numtext(value):
    return repr(number(value))


def read_curve(words):
    kind, label = words[:2]
    arity = ARITY[kind]
    if len(words) not in (2 + arity, 4 + arity):
        raise ValueError(f"{kind} 曲线的参数数量错误")
    values = words[2:2 + arity]
    if kind == "circle":
        if values[-1] not in ("cw", "ccw"):
            raise ValueError("整圆方向须为 cw 或 ccw")
        values = [number(v) for v in values[:-1]] + [values[-1]]
    else:
        values = [number(v) for v in values]
    sampling = None
    if len(words) > arity + 2:
        mode, raw = words[-2:]
        if mode not in ("count", "spacing"):
            raise ValueError(f"未知的边界采样方式 {mode}")
        sampling = {"mode": mode, "value": integer(raw) if mode == "count" else number(raw)}
        if sampling["value"] <= 0:
            raise ValueError("边界参考数/间距必须大于零")
    return {"kind": kind, "tag": token(label), "values": values, "sampling": sampling}


def parse_geom(text):
    """Read editable geometry, deferring topology and sizing checks to the engine."""
    if not isinstance(text, str):
        raise ValueError("需要 .geom 文本")
    model = {"spacing": None, "refine": None, "layers": None,
             "ghostLayers": {"count": 0, "tags": []}, "loops": []}
    seen = set()
    loop = None
    for line_no, line in enumerate(text.lstrip("\ufeff").splitlines(), 1):
        words = line.partition("#")[0].split()
        if not words:
            continue
        cmd = words[0]
        try:
            if cmd in CONTROLS:
                if loop is not None or cmd in seen:
                    raise ValueError(f"{cmd} 只能在环外声明一次")
                seen.add(cmd)
            if cmd == "spacing" and len(words) == 2:
                model["spacing"] = number(words[1])
            elif cmd == "refine" and len(words) == 5:
                model["refine"] = dict(tag=token(words[1]), near=number(words[2]),
                                       plateau=number(words[3]), width=number(words[4]))
            elif cmd in ("layers", "ghost_layers") and len(words) >= (3 if cmd == "layers" else 2):
                key = "ghostLayers" if cmd == "ghost_layers" else "layers"
                model[key] = dict(count=integer(words[1]), tags=[token(w) for w in words[2:]])
            elif cmd in ("outer", "hole") and len(words) == 2:
                if loop is not None:
                    raise ValueError("上一条环缺少 end")
                loop = {"kind": cmd, "name": token(words[1]), "curves": []}
                model["loops"].append(loop)
            elif cmd == "end" and len(words) == 1 and loop is not None:
                loop = None
            elif cmd in ARITY and loop is not None and len(words) >= 2:
                loop["curves"].append(read_curve(words))
            else:
                raise ValueError(f"无法识别指令或参数 {cmd}")
        except ValueError as err:
            raise ValueError(f"第 {line_no} 行：{err}") from err
    if loop is not None:
        raise ValueError(f"环 {loop['name']} 缺少 end")
    if model["spacing"] is None:
        raise ValueError("输入缺少 spacing 指令")
    if ("refine" in seen) != ("layers" in seen):
        raise ValueError("近壁加密需要同时声明 refine 和 layers，请补全其中缺少的指令。")
    # The native VTK numbers the outer loop first, then holes in input order.
    model["loops"].sort(key=lambda entry: entry["kind"] != "outer")
    return model


def render_geom(model):
    def write_tags(option):
        if not isinstance(option["tags"], list):
            raise ValueError("边界标签列表无效")
        return [str(integer(option["count"])), *(token(tag) for tag in option["tags"])]

    def write_curve(curve):
        kind = curve["kind"]
        if kind not in ARITY or len(curve["values"]) != ARITY[kind]:
            raise ValueError("曲线类型或参数数量错误")
        raw = curve["values"]
        if kind == "circle":
            if raw[-1] not in ("cw", "ccw"):
                raise ValueError("整圆方向须为 cw 或 ccw")
            values = [numtext(v) for v in raw[:-1]] + [raw[-1]]
        else:
            values = [numtext(v) for v in raw]
        line = [kind, token(curve["tag"]), *values]
        s = curve.get("sampling")
        if s is not None:
            if s["mode"] == "count":
                line.extend(["count", str(integer(s["value"]))])
            elif s["mode"] == "spacing":
                line.extend(["spacing", numtext(s["value"])])
            else:
                raise ValueError("未知的边界采样方式")
        return " ".join(line)

    try:
        lines = ["spacing " + numtext(model["spacing"])]
        refine = model.get("refine")
        if refine is not None:
            lines.append(" ".join(["refine", token(refine["tag"]), numtext(refine["near"]),
                                   numtext(refine["plateau"]), numtext(refine["width"])]))
        if model.get("layers") is not None:
            lines.append(" ".join(["layers", *write_tags(model["layers"])]))
        ghosts = model.get("ghostLayers")
        if ghosts is not None and (ghosts["count"] != 0 or ghosts["tags"]):
            lines.append(" ".join(["ghost_layers", *write_tags(ghosts)]))
        for loop in model["loops"]:
            if loop["kind"] not in ("outer", "hole"):
                raise ValueError("环类型须为 outer 或 hole")
            lines.extend(["", loop["kind"] + " " + token(loop["name"])])
            lines.extend(write_curve(curve) for curve in loop["curves"])
            lines.append("end")
    except (AttributeError, KeyError, TypeError, IndexError) as err:
        raise ValueError("模型结构或必填字段有误") from err
    return "\n".join(lines) + "\n"
