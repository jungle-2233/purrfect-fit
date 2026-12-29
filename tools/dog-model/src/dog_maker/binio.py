import copy
import gzip
import json
import struct

import numpy as np


class Bin:
    """dog.bin 읽고 쓰기. raw는 압축을 푼 내용이다. 좌표는 블렌더(위=Z, 앞=-Y)로 돌려준다"""

    def __init__(s, raw):
        s.hair = None
        n = struct.unpack("<I", raw[:4])[0]
        s.h = json.loads(raw[4 : 4 + n])
        s.off = 4 + n
        s.raw = bytearray(raw)

    def copy(s):
        """원래 것을 그대로 두고 고칠 수 있는 것"""
        b = copy.copy(s)
        b.h = copy.deepcopy(s.h)
        b.raw = bytearray(s.raw)
        return b

    def arr(s, k):
        t, o, n = s.h["arrays"][k]
        return np.frombuffer(s.raw, np.dtype(t), n, s.off + o)

    def strands(s):
        if s.hair:
            return s.hair  # 두 단계가 이어서 쓴다
        h = s.h
        K = h["K"]
        m = h["strands"]
        r = s.arr("root").reshape(-1, 4).astype(np.float64) / 65535
        root = r[:, :3] * np.array(h["size"]) + np.array(h["lo"])
        ext = r[:, 3] * h["breed"]["reach"]
        p = s.arr("pts").reshape(m, K)
        q = np.stack([p & 511, (p >> 9) & 511, (p >> 18) & 511], -1) / 510.0
        d = (q - 0.5) * 2 * ext[:, None, None]
        pos = root[:, None] + d
        B = lambda q: np.stack([q[..., 0], -q[..., 2], q[..., 1]], -1)
        c = s.arr("col").reshape(m, 4)
        s.hair = B(root), B(pos), (c[:, :3] / 255.0) ** 2, (p >> 27) / 31 * 0.62
        return s.hair

    def skin(s):
        B = lambda q: np.stack([q[..., 0], -q[..., 2], q[..., 1]], -1)
        return (
            B(s.arr("sPos").reshape(-1, 3).astype(np.float64)),
            B(s.arr("sNor").reshape(-1, 4)[:, :3] / 127.0),
            s.arr("sIdx").reshape(-1, 3),
        )

    def put(s, k, a):
        s.hair = None
        t, o, n = s.h["arrays"][k]
        a = np.ascontiguousarray(a.astype(t)).tobytes()
        s.raw[s.off + o : s.off + o + len(a)] = a

    def head(s):
        """머리말(s.h)을 고친 뒤 부른다"""
        hd = json.dumps(s.h).encode()
        hd += b" " * (-(len(hd) + 4) % 8)
        s.raw = bytearray(struct.pack("<I", len(hd)) + hd + bytes(s.raw[s.off :]))
        s.off = 4 + len(hd)

    def pack(s):
        """dog.bin 파일 내용"""
        return gzip.compress(s.raw, 1)  # 6으로 해도 1%만 작아지고 두 배 걸린다
