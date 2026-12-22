"""Packs CelesTrak's list of active satellites into the two files the pages read. Usage: python3 orbits.py active.csv"""
import csv, datetime, gzip, json, math, pathlib, re, struct, sys

here = pathlib.Path(__file__).resolve().parent
rows = list(csv.DictReader(open(sys.argv[1], encoding='utf-8')))
MU, J2, EARTH, TURN = 398600.4418, 1.08262668e-3, 6378.137, 2 * math.pi
start = max(datetime.datetime.fromisoformat(row['EPOCH']) for row in rows).replace(hour=0, minute=0, second=0, microsecond=0)
if len(sys.argv) > 2:
    start = datetime.datetime.fromisoformat(sys.argv[2])


def kind(name, axis):
    """0 Starlink, 1 other broadband, 2 navigation, 3 geostationary, 4 everything else, 5 stations and ships"""
    if 'STARLINK' in name: return 0
    if any(word in name for word in ('ISS (', 'CSS (', 'SHENZHOU', 'TIANZHOU', 'DRAGON', 'SOYUZ-MS', 'PROGRESS', 'CYGNUS')): return 5
    if axis > 20000 and any(word in name for word in ('GPS', 'NAVSTAR', 'GALILEO', 'GSAT0', 'BEIDOU', 'GLONASS', 'COSMOS 24', 'COSMOS 25', 'QZS', 'IRNSS', 'NVS-')): return 2
    if axis > 38000: return 3
    if any(word in name for word in ('ONEWEB', 'KUIPER', 'QIANFAN', 'HULIANWANG', 'GUOWANG', 'IRIDIUM', 'GLOBALSTAR', 'ORBCOMM', 'TIANQI', 'LEO-', 'AMAZON')): return 1
    return 4


found, notable = [], {}
for row in rows:
    motion = float(row['MEAN_MOTION']) * TURN / 86400
    axis, ecc = (MU / motion ** 2) ** (1 / 3), float(row['ECCENTRICITY'])
    tilt, node, perigee, anomaly = (math.radians(float(row[key])) for key in ('INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY'))
    # Bring every satellite to the same moment. The flattened Earth slowly turns each orbit.
    later = (start - datetime.datetime.fromisoformat(row['EPOCH'])).total_seconds()
    pull = 1.5 * J2 * (EARTH / (axis * (1 - ecc * ecc))) ** 2 * motion
    node -= pull * math.cos(tilt) * later
    perigee += pull * (2 - 2.5 * math.sin(tilt) ** 2) * later
    anomaly += (motion + pull * math.sqrt(1 - ecc * ecc) * (1 - 1.5 * math.sin(tilt) ** 2)) * later
    name = row['OBJECT_NAME']
    path = (motion, ecc, tilt, node % TURN, perigee % TURN, anomaly % TURN)
    found.append((kind(name.upper(), axis), *path, int(row['OBJECT_ID'][:4] or start.year), name))
    for label, wanted in (('天宫', 'CSS (TIANHE)'), ('国际空间站', 'ISS (ZARYA)'), ('哈勃', 'HST')):
        if name == wanted: notable[label] = path

# Similar neighbours compress well.
found.sort(key=lambda item: (item[0], round(item[3], 3), round(item[4], 2), item[6]))
fastest = max(item[1] for item in found) * 1.0001
head = json.dumps({'count': len(found), 'epoch': start.isoformat() + 'Z', 'motion': fastest, 'classes': [sum(item[0] == k for item in found) for k in range(6)], 'notable': notable}, ensure_ascii=False, separators=(',', ':')).encode()
head += b' ' * (-len(head) % 4)
column = lambda n, top: b''.join(struct.pack('<H', max(0, min(65535, round(item[n] / top * 65535)))) for item in found)
data = struct.pack('<I', len(head)) + head + b''.join(struct.pack('<I', round(item[1] / fastest * (2 ** 24 - 1))) for item in found)
data += column(2, 1) + column(3, math.pi) + column(4, TURN) + column(5, TURN) + column(6, TURN) + bytes(item[0] for item in found) + bytes(item[7] - 1950 for item in found)
(here / '../../web/shell/home/orbits.bin').resolve().write_bytes(gzip.compress(data, 9, mtime=0))
names = (re.sub(r'\s*\[.*?\]', '', item[8]).strip() for item in found)
(here / 'page/src/names.bin').write_bytes(gzip.compress('\n'.join('*' + name[9:] if name.startswith('STARLINK-') else name for name in names).encode(), 9, mtime=0))
print(len(found), '颗，', start.date(), json.loads(head)['classes'])
