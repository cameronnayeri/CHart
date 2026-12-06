declare module 'pathkit-wasm/bin/pathkit.js' {
  const init: (opts?: { wasmBinary?: ArrayBuffer | Uint8Array; locateFile?: (f: string) => string }) => Promise<any>;
  export default init;
}
declare module 'canvaskit-wasm/bin/canvaskit.js' {
  const init: (opts?: { wasmBinary?: ArrayBuffer | Uint8Array; locateFile?: (f: string) => string }) => Promise<any>;
  export default init;
}

// opentype.js 2.0 ships without type declarations. Only what the app uses is typed here.
declare module 'opentype.js' {
  export class Path {
    commands: Array<{ type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number }>;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    curveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void;
    close(): void;
    toPathData(decimals?: number): string;
  }
  export class Glyph {
    constructor(opts: { name: string; unicode?: number; unicodes?: number[]; advanceWidth: number; path: Path });
    name: string;
    unicode?: number;
    unicodes: number[];
    advanceWidth: number;
    path: Path;
    getBoundingBox(): { x1: number; y1: number; x2: number; y2: number };
  }
  export class Font {
    constructor(opts: Record<string, unknown>);
    unitsPerEm: number;
    ascender: number;
    descender: number;
    names: Record<string, Record<string, Record<string, string>>>;
    glyphs: { length: number; get(i: number): Glyph };
    tables: Record<string, any>;
    charToGlyph(c: string): Glyph;
    toArrayBuffer(): ArrayBuffer;
  }
  export function parse(buffer: ArrayBuffer): Font;
}
