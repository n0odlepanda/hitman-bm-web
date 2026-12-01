/**
 * PRP: object properties. See docs/FORMATS.md §6.
 *
 * Deliberately minimal: we walk the opcode stream only far enough to get, per scene
 * object, its Matrix (ZMatrix33F) + Position (ZVector3F) and its parent in the object tree.
 *
 * Based on BMEdit (https://github.com/ReGlacier/BMEdit, MIT): header layout (PRPHeader),
 * token table (PRPTokenTable), opcode values and operand sizes (PRPOpCode / PRPByteCode),
 * ZDefines layout (PRPZDefines), the object visit order (SceneObjectPropertiesLoader:
 * properties -> controllers -> children) and the ZGEOM property order from its type
 * database (Assets/g1/ZGEOM.json: BoundingBox, Matrix, Position, IsInactive, PrimId).
 * The code below is our own implementation.
 */

export interface PrpTransform {
  /** 3x3 rotation, the 9 floats in file order. */
  matrix: Float32Array;
  position: [number, number, number];
}

export interface PrpObject {
  /** Index in visit order; 0 = implicit ROOT, i = GMS entity i-1. */
  index: number;
  /** Parent object index, -1 for ROOT. */
  parent: number;
  transform: PrpTransform | null;
}

export interface PrpFile {
  flags: number;
  objectCount: number;
  objects: PrpObject[];
}

const MAGIC = "IOPacked v0.1";
const HEADER_SIZE = 0x1f;

// Opcodes (values from BMEdit's PRPOpCode).
const OP = {
  Array: 0x01, BeginObject: 0x02, Reference: 0x03, Container: 0x04, Char: 0x05, Bool: 0x06,
  Int8: 0x07, Int16: 0x08, Int32: 0x09, Float32: 0x0a, Float64: 0x0b, String: 0x0c,
  RawData: 0x0d, Enum: 0x0e, StringArray: 0x0f, Bitfield: 0x10,
  EndArray: 0x7c, SkipMark: 0x7d, EndObject: 0x7e, EndOfStream: 0x7f,
} as const;
const NAMED = 0x80; // "Named*" variants = base opcode | 0x80

interface Token {
  op: number; // base opcode (Named bit stripped)
  at: number; // offset of the opcode byte
  i32: number; // integer operand (count/capacity/value), 0 if none
  f32: number; // float operand for Float32
}

class Reader {
  private readonly v: DataView;
  pos = 0;
  constructor(
    private readonly u8: Uint8Array,
    private readonly tokenStrings: boolean,
  ) {
    this.v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  }

  u32(): number {
    const x = this.v.getUint32(this.pos, true);
    this.pos += 4;
    return x;
  }

  /** Read one opcode and its operand(s). */
  next(): Token {
    if (this.pos >= this.u8.length) throw new Error("PRP: unexpected end of data");
    const at = this.pos;
    const raw = this.u8[this.pos++]!;
    const op = raw === 0x8e ? OP.Enum : raw >= 0x7c ? raw : raw & ~NAMED;
    const t: Token = { op, at, i32: 0, f32: 0 };
    switch (op) {
      case OP.BeginObject:
      case OP.EndObject:
      case OP.EndArray:
      case OP.SkipMark:
      case OP.EndOfStream:
        break;
      case OP.Char:
      case OP.Bool:
      case OP.Int8:
        t.i32 = this.u8[this.pos++]!;
        break;
      case OP.Int16:
        t.i32 = this.v.getInt16(this.pos, true);
        this.pos += 2;
        break;
      case OP.Float32:
        t.f32 = this.v.getFloat32(this.pos, true);
        this.pos += 4;
        break;
      case OP.Float64:
        this.pos += 8;
        break;
      case OP.Array:
      case OP.Container:
      case OP.Int32:
      case OP.Bitfield:
      case OP.Enum:
        t.i32 = this.v.getInt32(this.pos, true);
        this.pos += 4;
        break;
      case OP.String:
        t.i32 = this.u32();
        if (!this.tokenStrings) this.pos += t.i32; // inline string of that length
        break;
      case OP.StringArray:
        t.i32 = this.u32();
        this.pos += t.i32 * 4; // token indices
        break;
      case OP.RawData:
        t.i32 = this.u32();
        this.pos += t.i32;
        break;
      default:
        throw new Error(`PRP: unsupported opcode 0x${raw.toString(16)} at 0x${at.toString(16)}`);
    }
    return t;
  }

  expect(op: number): Token {
    const t = this.next();
    if (t.op !== op) throw new Error(`PRP: expected opcode 0x${op.toString(16)} at 0x${t.at.toString(16)}, got 0x${t.op.toString(16)}`);
    return t;
  }
}

export function parsePrp(data: Uint8Array): PrpFile {
  const magic = String.fromCharCode(...data.subarray(0, MAGIC.length));
  if (magic !== MAGIC || data[MAGIC.length] !== 0) throw new Error("PRP: bad magic");
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const flags = v.getUint32(0x0f, true);
  const totalKeys = v.getUint32(0x17, true);
  const zDefinesOffset = v.getUint32(0x1b, true);
  const tokenStrings = ((flags >> 2) & 1) === 1; // strings are token-table indices
  if (!tokenStrings) throw new Error("PRP: files without token table are not supported yet");
  // Token table (totalKeys + 1 NUL-terminated strings) sits between header and ZDefines; we don't need it.
  void totalKeys;

  const r = new Reader(data, tokenStrings);
  r.pos = HEADER_SIZE + zDefinesOffset;
  const objectCount = r.u32();
  skipZDefines(r);

  const objects: PrpObject[] = [];
  // Iterative depth-first visit (deep hierarchies would overflow recursion).
  // Each frame = an object whose children are still being read.
  const stack: { index: number; remaining: number }[] = [];
  const visitOne = (parent: number) => {
    const index = objects.length;
    const transform = readProperties(r);
    objects.push({ index, parent, transform });
    // Controllers: Container(n) of { String name, BeginObject ... EndObject }
    const controllers = r.expect(OP.Container).i32;
    for (let c = 0; c < controllers; c++) {
      r.expect(OP.String);
      r.expect(OP.BeginObject);
      skipObjectBody(r);
    }
    // Children: Container(n), each a full object.
    const children = r.expect(OP.Container).i32;
    stack.push({ index, remaining: children });
  };

  visitOne(-1);
  while (stack.length) {
    const top = stack[stack.length - 1]!;
    if (top.remaining === 0) {
      stack.pop();
      continue;
    }
    top.remaining--;
    visitOne(top.index);
  }
  return { flags, objectCount, objects };
}

/** ZDefines: Container(n) of { String name, Int32 kind, value }. Layout per BMEdit PRPZDefines. */
function skipZDefines(r: Reader) {
  const n = r.expect(OP.Container).i32;
  for (let i = 0; i < n; i++) {
    r.expect(OP.String);
    const kind = r.expect(OP.Int32).i32;
    switch (kind) {
      case 2: // Array_Int32
      case 3: {
        // Array_Float32
        r.expect(OP.Int32);
        const len = r.expect(OP.Array).i32;
        for (let k = 0; k < len; k++) r.next();
        r.expect(OP.EndArray);
        break;
      }
      case 0x0c:
      case 0x0e:
      case 0x10: // string refs
        r.expect(OP.String);
        break;
      case 0x11: {
        // string ref table
        const m = r.expect(OP.Container).i32;
        for (let k = 0; k < m; k++) r.expect(OP.String);
        break;
      }
      default:
        throw new Error(`PRP: unknown ZDefine kind ${kind}`);
    }
  }
}

/**
 * Object property block: BeginObject, properties..., EndObject.
 * Every scene object type derives from ZGEOM, whose properties come first:
 * BoundingBox, Matrix (Array of 9 Float32), Position (Array of 3 Float32), ...
 * So the first 9-float array is the matrix and the 3-float array right after it is the position.
 */
function readProperties(r: Reader): PrpTransform | null {
  r.expect(OP.BeginObject);
  let depth = 0;
  let transform: PrpTransform | null = null;
  for (;;) {
    const t = r.next();
    if (t.op === OP.BeginObject) depth++;
    else if (t.op === OP.EndObject) {
      if (depth === 0) return transform;
      depth--;
    } else if (t.op === OP.EndOfStream) throw new Error("PRP: end of stream inside object");
    else if (!transform && depth === 0 && t.op === OP.Array && t.i32 === 9) {
      const m = readFloatArray(r, 9);
      if (!m) continue;
      const save = r.pos;
      const next = r.next();
      const p = next.op === OP.Array && next.i32 === 3 ? readFloatArray(r, 3) : null;
      if (!p) {
        r.pos = save;
        continue;
      }
      transform = { matrix: m, position: [p[0]!, p[1]!, p[2]!] };
    }
  }
}

/** Read `n` Float32 tokens + EndArray. Returns null (and rewinds) if it is not a float array. */
function readFloatArray(r: Reader, n: number): Float32Array | null {
  const start = r.pos;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = r.next();
    if (t.op !== OP.Float32) {
      r.pos = start;
      return null;
    }
    out[i] = t.f32;
  }
  if (r.next().op !== OP.EndArray) {
    r.pos = start;
    return null;
  }
  return out;
}

function skipObjectBody(r: Reader) {
  let depth = 0;
  for (;;) {
    const t = r.next();
    if (t.op === OP.BeginObject) depth++;
    else if (t.op === OP.EndObject) {
      if (depth === 0) return;
      depth--;
    } else if (t.op === OP.EndOfStream) throw new Error("PRP: end of stream inside controller");
  }
}
