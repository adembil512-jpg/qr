// exporter.js — Pure-JS Zero-Dependency 3D Print Exporter (.STL Binary & Multi-Color .3MF)
// Converts Y-up millimeter coordinates (where y = -baseThicknessMM is the bottom of the print)
// into standard 3D-slicer Z-up millimeter coordinates resting flat on the build plate at Z = 0.0 mm!
//
// Axis mapping (right-handed, preserves outward CCW winding):
//   x_slicer = x_mm + shiftX (centered around 0)
//   y_slicer = -z_mm
//   z_slicer = y_mm + baseThicknessMM  (bottom sits exactly at Z = 0.000 mm!)

import { PRINT_SPEC } from './qr-sculpture.js';

function mapPointToSlicer(x, y, z) {
  return [x, -z, y + PRINT_SPEC.baseThicknessMM];
}

function triNormal(ax, ay, az, bx, by, bz, cx, cy, cz) {
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const vx = cx - ax, vy = cy - ay, vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

// ============================================================================
// 1. BINARY .STL EXPORTER (Exact millimeters, Z-up, build plate at Z = 0)
// ============================================================================
export function buildBinarySTL(parts) {
  let totalTris = 0;
  for (const part of parts) {
    totalTris += part.trianglesMM.length / 9;
  }

  const byteLength = 84 + totalTris * 50;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  const headerText = `3D Printable QR Christmas Tree (${PRINT_SPEC.baseSizeMM}x${PRINT_SPEC.baseSizeMM}mm) - Z-up mm`;
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < headerText.length ? headerText.charCodeAt(i) : 32);
  }
  view.setUint32(80, totalTris, true);

  let offset = 84;
  for (const part of parts) {
    const arr = part.trianglesMM;
    for (let i = 0; i < arr.length; i += 9) {
      const a = mapPointToSlicer(arr[i], arr[i + 1], arr[i + 2]);
      const b = mapPointToSlicer(arr[i + 3], arr[i + 4], arr[i + 5]);
      const c = mapPointToSlicer(arr[i + 6], arr[i + 7], arr[i + 8]);
      const n = triNormal(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);

      view.setFloat32(offset, n[0], true); offset += 4;
      view.setFloat32(offset, n[1], true); offset += 4;
      view.setFloat32(offset, n[2], true); offset += 4;

      view.setFloat32(offset, a[0], true); offset += 4;
      view.setFloat32(offset, a[1], true); offset += 4;
      view.setFloat32(offset, a[2], true); offset += 4;

      view.setFloat32(offset, b[0], true); offset += 4;
      view.setFloat32(offset, b[1], true); offset += 4;
      view.setFloat32(offset, b[2], true); offset += 4;

      view.setFloat32(offset, c[0], true); offset += 4;
      view.setFloat32(offset, c[1], true); offset += 4;
      view.setFloat32(offset, c[2], true); offset += 4;

      view.setUint16(offset, 0, true); offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

// ============================================================================
// 2. MULTI-COLOR .3MF EXPORTER (Spec-compliant ZIP + 3MF Core XML with materials)
//    Ready for Bambu Studio, OrcaSlicer, PrusaSlicer, and Cura!
// ============================================================================
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// Minimal spec-compliant stored ZIP writer (method 0 — universally supported by all 3MF slicers)
function buildStoredZip(entries) {
  const encoder = new TextEncoder();
  const prepared = entries.map((e) => {
    const nameBytes = encoder.encode(e.name);
    const dataBytes = typeof e.data === 'string' ? encoder.encode(e.data) : e.data;
    return {
      nameBytes,
      dataBytes,
      crc: crc32(dataBytes),
      offset: 0,
    };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const p of prepared) {
    p.offset = localTotal;
    localTotal += 30 + p.nameBytes.length + p.dataBytes.length;
    centralTotal += 46 + p.nameBytes.length;
  }

  const out = new Uint8Array(localTotal + centralTotal + 22);
  const view = new DataView(out.buffer);
  let pos = 0;

  // Local file headers + payloads
  for (const p of prepared) {
    view.setUint32(pos, 0x04034b50, true); pos += 4;
    view.setUint16(pos, 20, true); pos += 2; // version needed
    view.setUint16(pos, 0, true); pos += 2;  // flags
    view.setUint16(pos, 0, true); pos += 2;  // compression: stored (0)
    view.setUint16(pos, 0, true); pos += 2;  // mod time
    view.setUint16(pos, 0, true); pos += 2;  // mod date
    view.setUint32(pos, p.crc, true); pos += 4;
    view.setUint32(pos, p.dataBytes.length, true); pos += 4;
    view.setUint32(pos, p.dataBytes.length, true); pos += 4;
    view.setUint16(pos, p.nameBytes.length, true); pos += 2;
    view.setUint16(pos, 0, true); pos += 2; // extra len
    out.set(p.nameBytes, pos); pos += p.nameBytes.length;
    out.set(p.dataBytes, pos); pos += p.dataBytes.length;
  }

  const centralStart = pos;
  for (const p of prepared) {
    view.setUint32(pos, 0x02014b50, true); pos += 4;
    view.setUint16(pos, 20, true); pos += 2; // version made by
    view.setUint16(pos, 20, true); pos += 2; // version needed
    view.setUint16(pos, 0, true); pos += 2;  // flags
    view.setUint16(pos, 0, true); pos += 2;  // method 0
    view.setUint16(pos, 0, true); pos += 2;
    view.setUint16(pos, 0, true); pos += 2;
    view.setUint32(pos, p.crc, true); pos += 4;
    view.setUint32(pos, p.dataBytes.length, true); pos += 4;
    view.setUint32(pos, p.dataBytes.length, true); pos += 4;
    view.setUint16(pos, p.nameBytes.length, true); pos += 2;
    view.setUint16(pos, 0, true); pos += 2; // extra len
    view.setUint16(pos, 0, true); pos += 2; // comment len
    view.setUint16(pos, 0, true); pos += 2; // disk start
    view.setUint16(pos, 0, true); pos += 2; // internal attrs
    view.setUint32(pos, 0, true); pos += 4; // external attrs
    view.setUint32(pos, p.offset, true); pos += 4;
    out.set(p.nameBytes, pos); pos += p.nameBytes.length;
  }

  // End of central directory
  view.setUint32(pos, 0x06054b50, true); pos += 4;
  view.setUint16(pos, 0, true); pos += 2;
  view.setUint16(pos, 0, true); pos += 2;
  view.setUint16(pos, prepared.length, true); pos += 2;
  view.setUint16(pos, prepared.length, true); pos += 2;
  view.setUint32(pos, centralTotal, true); pos += 4;
  view.setUint32(pos, centralStart, true); pos += 4;
  view.setUint16(pos, 0, true); pos += 2;

  return out;
}

function xmlEscape(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeColorHex(hex) {
  const clean = String(hex).replace(/^#/, '').toUpperCase();
  return `#${clean.length === 6 ? clean + 'FF' : clean}`;
}

export function buildMultiColor3MF(parts) {
  // Merge parts that share the exact same hex color (e.g. 2-color mode merges all dark parts into 1 filament!)
  const mergedMap = new Map();
  for (const part of parts) {
    const key = `${part.hex.toLowerCase()}::${part.name}`;
    if (!mergedMap.has(key)) {
      mergedMap.set(key, { name: part.name, hex: part.hex, chunks: [] });
    }
    mergedMap.get(key).chunks.push(part.trianglesMM);
  }
  const mergedParts = [...mergedMap.values()];

  const materialsXml = mergedParts
    .map((p) => `      <base name="${xmlEscape(p.name)}" displaycolor="${normalizeColorHex(p.hex)}" />`)
    .join('\n');

  const objectsXml = [];
  const componentRefs = [];

  mergedParts.forEach((part, idx) => {
    const objectId = idx + 2; // id=1 is basematerials, id=2..N+1 are mesh parts, id=N+2 is assembly
    const vertMap = new Map();
    const verts = [];
    const tris = [];

    const getVertIdx = (x, y, z) => {
      const rx = Math.round(x * 1000) / 1000;
      const ry = Math.round(y * 1000) / 1000;
      const rz = Math.round(z * 1000) / 1000;
      const k = `${rx},${ry},${rz}`;
      let vi = vertMap.get(k);
      if (vi === undefined) {
        vi = verts.length;
        vertMap.set(k, vi);
        verts.push(`          <vertex x="${rx}" y="${ry}" z="${rz}" />`);
      }
      return vi;
    };

    for (const arr of part.chunks) {
      for (let i = 0; i < arr.length; i += 9) {
        const a = mapPointToSlicer(arr[i], arr[i + 1], arr[i + 2]);
        const b = mapPointToSlicer(arr[i + 3], arr[i + 4], arr[i + 5]);
        const c = mapPointToSlicer(arr[i + 6], arr[i + 7], arr[i + 8]);
        const i0 = getVertIdx(a[0], a[1], a[2]);
        const i1 = getVertIdx(b[0], b[1], b[2]);
        const i2 = getVertIdx(c[0], c[1], c[2]);
        if (i0 !== i1 && i1 !== i2 && i2 !== i0) {
          tris.push(`          <triangle v1="${i0}" v2="${i1}" v3="${i2}" pid="1" p1="${idx}" />`);
        }
      }
    }

    objectsXml.push(
`    <object id="${objectId}" name="${xmlEscape(part.name)}" type="model" pid="1" pindex="${idx}">
      <mesh>
        <vertices>
${verts.join('\n')}
        </vertices>
        <triangles>
${tris.join('\n')}
        </triangles>
      </mesh>
    </object>`
    );
    componentRefs.push(`        <component objectid="${objectId}" />`);
  });

  const assemblyId = mergedParts.length + 2;
  const modelXml =
`<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">3D Printable QR Christmas Tree</metadata>
  <metadata name="Designer">Adem Bilgin — adembil512-jpg.github.io/qr/</metadata>
  <resources>
    <basematerials id="1">
${materialsXml}
    </basematerials>
${objectsXml.join('\n')}
    <object id="${assemblyId}" name="Yilbasi-3D-QR-Agac" type="model">
      <components>
${componentRefs.join('\n')}
      </components>
    </object>
  </resources>
  <build>
    <item objectid="${assemblyId}" />
  </build>
</model>`;

  const contentTypesXml =
`<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>`;

  const relsXml =
`<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`;

  return buildStoredZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: relsXml },
    { name: '3D/3dmodel.model', data: modelXml },
  ]);
}

function triggerDownload(bytes, filename, mimeType) {
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1500);
}

export function downloadSTL(parts, paletteId = 'ams5') {
  const bytes = buildBinarySTL(parts);
  triggerDownload(bytes, `yilbasi-3d-qr-agac-${paletteId}.stl`, 'model/stl');
  return bytes.byteLength;
}

export function download3MF(parts, paletteId = 'ams5') {
  const bytes = buildMultiColor3MF(parts);
  triggerDownload(bytes, `yilbasi-3d-qr-agac-${paletteId}.3mf`, 'model/3mf');
  return bytes.byteLength;
}
