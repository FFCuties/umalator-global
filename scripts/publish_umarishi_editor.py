"""Add the UmaRishi editor package to an already-built FFCuties Pages artifact."""

from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from shutil import copyfile
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


FILES = (
    'compare/index.html', 'bundle.js', 'bundle.css', 'simulator.worker.js',
    'skill-catalog.js', 'build-io.js', 'build-card.js', 'ocr-reading.js', 'partner-import.js', 'LICENSE',
)


def publish(dist):
    bridge = Path(__file__).resolve().parents[1] / 'overlay/umarishi-partner-bridge.html'
    copyfile(bridge, dist / bridge.name)
    packed = BytesIO()
    with ZipFile(packed, 'w') as archive:
        for name in FILES:
            # Stable ZIP metadata keeps identical publications at the same URL.
            archive.writestr(ZipInfo(name), (dist / name).read_bytes(), compress_type=ZIP_DEFLATED)
    contents = packed.getvalue()
    digest = sha256(contents).hexdigest()
    (dist / f'umarishi-editor-{digest}.zip').write_bytes(contents)
    manifest = dict(schema='umarishi-editor-v1', sha256=digest, size=len(contents))
    (dist / 'umarishi-editor.json').write_text(json.dumps(manifest) + '\n', encoding='utf-8')


if __name__ == '__main__':
    publish(Path(sys.argv[1] if len(sys.argv) > 1 else 'dist'))
