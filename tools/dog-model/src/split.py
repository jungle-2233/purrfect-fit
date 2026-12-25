"""강아지 파일에서 먼저 받을 털 수를 바꾼다. python src/split.py 강아지폴더 [먼저받을수]

dog.bin에 앞쪽 털만 남기고 나머지는 dog-more.bin으로 옮긴다. 털 순서가 섞여 있어 앞부분만 있어도 온몸에 고르게 난다.
"""
import gzip, json, struct, sys
from pathlib import Path

BYTES = dict(float32=4, uint32=4, uint16=2, uint8=1, int8=1)


def read(path):
    raw = gzip.decompress(path.read_bytes())
    start = 4 + struct.unpack('<I', raw[:4])[0]
    meta = json.loads(raw[4:start])
    return meta, {k: raw[start + at:start + at + n * BYTES[t]] for k, (t, at, n) in meta['arrays'].items()}


def write(path, meta, types, data):
    arrays, body = {}, bytearray()
    for k, x in data.items():
        arrays[k] = [types[k], len(body), len(x) // BYTES[types[k]]]
        body += x + b'\0' * (-len(x) % 8)
    head = json.dumps({**meta, 'arrays': arrays}).encode()
    head += b' ' * (-(len(head) + 4) % 8)
    path.write_bytes(gzip.compress(struct.pack('<I', len(head)) + head + body, 9, mtime=0))
    print(path, meta['strands'], '올', round(path.stat().st_size / 1e6, 1), 'MB')


def split(folder, first):
    meta, near = read(folder / 'dog.bin')
    rest, far = read(folder / 'dog-more.bin')
    fur = {k: near[k] + far[k] for k in far}  # 털 배열만 두 파일에 나뉘어 있다
    total = meta['strands'] + rest['strands']
    assert total == meta['full'] and first < total, (total, meta['full'], first)
    types = {k: v[0] for k, v in meta['arrays'].items()}
    cut = {k: len(x) // total * first for k, x in fur.items()}
    write(folder / 'dog.bin', {**meta, 'strands': first}, types, {k: fur[k][:cut[k]] if k in fur else x for k, x in near.items()})
    write(folder / 'dog-more.bin', {**rest, 'strands': total - first}, types, {k: x[cut[k]:] for k, x in fur.items()})


if __name__ == '__main__':
    split(Path(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 70000)
