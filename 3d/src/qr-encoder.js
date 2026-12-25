// Pure-JS ISO/IEC 18004 QR Code encoder (zero external dependencies).
// Supports Byte mode (UTF-8), ECC levels L/M/Q/H, automatic Version 1..6,
// GF(256) Reed-Solomon error correction, all 8 mask patterns with ISO penalty
// evaluation, BCH(15,5) format bits, timing, alignment, and finder patterns.

export const TARGET_URL = "https://adembil512-jpg.github.io/qr/";

// ISO/IEC 18004 Table 1 & Table 9 specifications for Versions 1..6.
// Each ECC entry: [totalDataCW, ecPerBlock, g1Blocks, g1DataCW, g2Blocks, g2DataCW]
const VERSION_SPECS = {
  1: {
    alignment: [],
    remainderBits: 0,
    ecc: {
      L: [19, 7, 1, 19, 0, 0],
      M: [16, 10, 1, 16, 0, 0],
      Q: [13, 13, 1, 13, 0, 0],
      H: [9, 17, 1, 9, 0, 0],
    },
  },
  2: {
    alignment: [6, 18],
    remainderBits: 7,
    ecc: {
      L: [34, 10, 1, 34, 0, 0],
      M: [28, 16, 1, 28, 0, 0],
      Q: [22, 22, 1, 22, 0, 0],
      H: [16, 28, 1, 16, 0, 0],
    },
  },
  3: {
    alignment: [6, 22],
    remainderBits: 7,
    ecc: {
      L: [55, 15, 1, 55, 0, 0],
      M: [44, 26, 1, 44, 0, 0],
      Q: [34, 18, 2, 17, 0, 0],
      H: [26, 22, 2, 13, 0, 0],
    },
  },
  4: {
    alignment: [6, 26],
    remainderBits: 7,
    ecc: {
      L: [80, 20, 1, 80, 0, 0],
      M: [64, 18, 2, 32, 0, 0],
      Q: [48, 26, 2, 24, 0, 0],
      H: [36, 16, 4, 9, 0, 0],
    },
  },
  5: {
    alignment: [6, 30],
    remainderBits: 7,
    ecc: {
      L: [108, 26, 1, 108, 0, 0],
      M: [86, 24, 2, 43, 0, 0],
      Q: [62, 18, 2, 15, 2, 16],
      H: [46, 22, 2, 11, 2, 12],
    },
  },
  6: {
    alignment: [6, 34],
    remainderBits: 7,
    ecc: {
      L: [136, 18, 2, 68, 0, 0],
      M: [108, 16, 4, 27, 0, 0],
      Q: [76, 24, 4, 19, 0, 0],
      H: [60, 28, 4, 15, 0, 0],
    },
  },
};

// Format info 2-bit ECC indicators (ISO/IEC 18004 Table 12)
const ECC_FORMAT_BITS = {
  L: 0b01,
  M: 0b00,
  Q: 0b11,
  H: 0b10,
};

// GF(256) lookup tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

// Compute Reed-Solomon generator polynomial of degree `degree`:
// g(x) = prod_{i=0}^{degree-1} (x - alpha^i), highest-degree coeff first.
function rsGeneratorPoly(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

// Compute `ecLen` Reed-Solomon parity bytes for `data` bytes.
function rsComputeRemainder(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const buf = new Uint8Array(data.length + ecLen);
  buf.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const factor = buf[i];
    if (factor !== 0) {
      for (let j = 0; j < gen.length; j++) {
        buf[i + j] ^= gfMul(gen[j], factor);
      }
    }
  }
  return buf.slice(data.length);
}

// Encode UTF-8 bytes into padded data codewords for Byte mode (Versions 1..6).
function buildDataCodewords(bytes, totalDataCW) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte = 0100 (4 bits)
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for Versions 1..9 in Byte mode
  pushBits(bytes.length, 8);
  // Payload bytes
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  const totalDataBits = totalDataCW * 8;
  // Terminator: up to 4 zero bits
  const termLen = Math.min(4, totalDataBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  // Convert to bytes
  const codewords = new Uint8Array(totalDataCW);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
    codewords[byteIdx++] = b;
  }

  // Pad remaining capacity with alternating 0xEC, 0x11
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (byteIdx < totalDataCW) {
    codewords[byteIdx++] = padBytes[padIdx & 1];
    padIdx++;
  }
  return codewords;
}

// Split into RS blocks, compute parity bytes, interleave, and produce bit stream.
function buildFinalBitStream(dataCW, spec, eccTuple) {
  const [, ecPerBlock, g1Blocks, g1DataCW, g2Blocks, g2DataCW] = eccTuple;
  const blocks = [];
  let offset = 0;

  for (let b = 0; b < g1Blocks; b++) {
    const slice = dataCW.slice(offset, offset + g1DataCW);
    offset += g1DataCW;
    blocks.push({ data: slice, ec: rsComputeRemainder(slice, ecPerBlock) });
  }
  for (let b = 0; b < g2Blocks; b++) {
    const slice = dataCW.slice(offset, offset + g2DataCW);
    offset += g2DataCW;
    blocks.push({ data: slice, ec: rsComputeRemainder(slice, ecPerBlock) });
  }

  const maxDataLen = Math.max(g1DataCW, g2DataCW);
  const interleaved = [];
  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < blocks.length; b++) {
      if (i < blocks[b].data.length) interleaved.push(blocks[b].data[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < blocks.length; b++) {
      interleaved.push(blocks[b].ec[i]);
    }
  }

  const bits = new Uint8Array(interleaved.length * 8 + spec.remainderBits);
  let bitPos = 0;
  for (let i = 0; i < interleaved.length; i++) {
    const byte = interleaved[i];
    for (let k = 7; k >= 0; k--) {
      bits[bitPos++] = (byte >>> k) & 1;
    }
  }
  // Remainder bits are already 0 in Uint8Array.
  return bits;
}

function makeBoolGrid(size, fill = false) {
  return Array.from({ length: size }, () => Array(size).fill(fill));
}

function cloneBoolGrid(grid) {
  return grid.map((row) => row.slice());
}

// Compute 15-bit format information (BCH(15,5) with generator 0x537, XOR mask 0x5412).
function computeFormatBits(eccLevel, maskPattern) {
  const data = (ECC_FORMAT_BITS[eccLevel] << 3) | (maskPattern & 0x7);
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) {
    if (rem & (1 << (i + 10))) {
      rem ^= 0x537 << i;
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

// Place both copies of the 15-bit format info according to ISO/IEC 18004 Fig. 25.
// Bit 14 is MSB, Bit 0 is LSB.
function writeFormatBits(modules, size, formatBits) {
  const bit = (idx) => ((formatBits >>> idx) & 1) === 1;

  // Copy 1 (around top-left finder)
  for (let i = 0; i <= 5; i++) modules[i][8] = bit(i);
  modules[7][8] = bit(6);
  modules[8][8] = bit(7);
  modules[8][7] = bit(8);
  for (let i = 9; i <= 14; i++) modules[8][14 - i] = bit(i);

  // Copy 2 (top-right horizontal & bottom-left vertical)
  for (let i = 0; i <= 7; i++) modules[8][size - 1 - i] = bit(i);
  for (let i = 8; i <= 14; i++) modules[size - 15 + i][8] = bit(i);
}

// 8 ISO/IEC 18004 mask predicates (applied only to non-function modules)
const MASK_FNS = [
  (r, c) => (r + c) % 2 === 0,
  (r, _c) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

// ISO/IEC 18004 Section 7.8.3.1 penalty score evaluation
function evaluatePenalty(modules, size) {
  let penalty = 0;

  // Rule 1: 5+ consecutive same-color modules in rows and columns
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of identical color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3: Finder-like 1:1:3:1:1 patterns with 4-module light margin (10111010000 or 00001011101)
  const patA = [true, false, true, true, true, false, true, false, false, false, false];
  const patB = [false, false, false, false, true, false, true, true, true, false, true];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      let matchA = true;
      let matchB = true;
      for (let k = 0; k < 11; k++) {
        if (modules[r][c + k] !== patA[k]) matchA = false;
        if (modules[r][c + k] !== patB[k]) matchB = false;
        if (!matchA && !matchB) break;
      }
      if (matchA) penalty += 40;
      if (matchB) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      let matchA = true;
      let matchB = true;
      for (let k = 0; k < 11; k++) {
        if (modules[r + k][c] !== patA[k]) matchA = false;
        if (modules[r + k][c] !== patB[k]) matchB = false;
        if (!matchA && !matchB) break;
      }
      if (matchA) penalty += 40;
      if (matchB) penalty += 40;
    }
  }

  // Rule 4: Balance of dark vs light modules
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) darkCount++;
    }
  }
  const total = size * size;
  const k = Math.floor(Math.abs((darkCount * 100) / total - 50) / 5);
  penalty += k * 10;

  return penalty;
}

/**
 * Encode `text` into a spec-compliant ISO/IEC 18004 QR Code (Versions 1..6, Byte mode).
 * @param {string} text
 * @param {"L"|"M"|"Q"|"H"} [eccLevel="M"]
 * @param {number|null} [forcedMask=null] Optional valid ISO mask (0..7) to select explicitly
 */
export function encodeQR(text, eccLevel = "M", forcedMask = null) {
  const level = String(eccLevel).toUpperCase();
  if (!(level in ECC_FORMAT_BITS)) {
    throw new Error(`Unsupported ECC level: ${eccLevel}. Expected L, M, Q, or H.`);
  }

  const bytes = new TextEncoder().encode(String(text));
  // Minimum bits needed: 4 (mode) + 8 (byte length) + 8 * bytes.length
  const neededBits = 12 + bytes.length * 8;

  let version = -1;
  for (let v = 1; v <= 6; v++) {
    const totalDataCW = VERSION_SPECS[v].ecc[level][0];
    if (neededBits <= totalDataCW * 8) {
      version = v;
      break;
    }
  }
  if (version === -1) {
    throw new Error(`Payload too large (${bytes.length} bytes) for QR Versions 1..6 at ECC ${level}.`);
  }

  const spec = VERSION_SPECS[version];
  const eccTuple = spec.ecc[level];
  const totalDataCW = eccTuple[0];
  const size = 17 + 4 * version;

  const dataCW = buildDataCodewords(bytes, totalDataCW);
  const bitStream = buildFinalBitStream(dataCW, spec, eccTuple);

  const baseModules = makeBoolGrid(size, false);
  const isFunction = makeBoolGrid(size, false);
  const isFinder = makeBoolGrid(size, false);
  const isAlignment = makeBoolGrid(size, false);
  const isTiming = makeBoolGrid(size, false);

  // 1. Place 3 Finder Patterns (7x7) + 1-module white separators
  const finderOrigins = [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ];
  for (const [r0, c0] of finderOrigins) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        isFunction[r][c] = true;
        if (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6) {
          isFinder[r][c] = true;
          const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
          baseModules[r][c] = dist === 3 || dist <= 1;
        } else {
          baseModules[r][c] = false; // 1-module light separator
        }
      }
    }
  }

  // 2. Place Timing Patterns (row 6 and col 6 between separators)
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    baseModules[6][i] = dark;
    isFunction[6][i] = true;
    isTiming[6][i] = true;

    baseModules[i][6] = dark;
    isFunction[i][6] = true;
    isTiming[i][6] = true;
  }

  // 3. Place Alignment Patterns (5x5), skipping any that overlap finder patterns
  const alignCoords = spec.alignment;
  for (let i = 0; i < alignCoords.length; i++) {
    for (let j = 0; j < alignCoords.length; j++) {
      const cr = alignCoords[i];
      const cc = alignCoords[j];
      // Skip corners overlapping the 3 finder patterns
      if ((i === 0 && j === 0) || (i === 0 && j === alignCoords.length - 1) || (i === alignCoords.length - 1 && j === 0)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const r = cr + dr;
          const c = cc + dc;
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          baseModules[r][c] = dist === 2 || dist === 0;
          isFunction[r][c] = true;
          isAlignment[r][c] = true;
        }
      }
    }
  }

  // 4. Fixed Dark Module at (4*version + 9, 8) = (size - 8, 8)
  baseModules[size - 8][8] = true;
  isFunction[size - 8][8] = true;

  // 5. Reserve Format Information modules before placing data bits
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunction[i][8] = true;
      isFunction[8][i] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunction[8][size - 1 - i] = true;
  }
  for (let i = 0; i < 7; i++) {
    isFunction[size - 1 - i][8] = true;
  }

  // 6. Zigzag placement of interleaved data + EC + remainder bits
  let bitIdx = 0;
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    // Skip vertical timing pattern column (col 6)
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = rightCol - dx;
        if (!isFunction[r][c]) {
          baseModules[r][c] = bitIdx < bitStream.length ? bitStream[bitIdx] === 1 : false;
          bitIdx++;
        }
      }
    }
    upward = !upward;
  }

  // 7. Evaluate mask patterns (all 8 by default, or an explicit valid ISO mask 0..7)
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = null;

  const maskIndices =
    forcedMask !== null && Number.isInteger(forcedMask) && forcedMask >= 0 && forcedMask <= 7
      ? [forcedMask]
      : [0, 1, 2, 3, 4, 5, 6, 7];

  for (const m of maskIndices) {
    const candidate = cloneBoolGrid(baseModules);
    const maskFn = MASK_FNS[m];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r][c] && maskFn(r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    const fmtBits = computeFormatBits(level, m);
    writeFormatBits(candidate, size, fmtBits);

    const score = evaluatePenalty(candidate, size);
    if (score < bestPenalty) {
      bestPenalty = score;
      bestMask = m;
      bestModules = candidate;
    }
  }

  return {
    version,
    size,
    modules: bestModules,
    isFinder,
    isAlignment,
    isTiming,
    eccLevel: level,
    mask: bestMask,
  };
}
