import {requireValid} from '../skills/s01/input.ts';

// Read the Unicode cmap before loading a private CSS family. Browser glyph fallback
// would otherwise be invisible to FontFace.check().
export function glyphCoverage(font: Buffer) {
  const u16 = (i: number) => font.readUInt16BE(i);
  const u32 = (i: number) => font.readUInt32BE(i);
  requireValid(u32(0) === 0x10000, 'Typography font must be a TrueType sfnt');
  let cmap = -1, limit = -1;
  for (let i=12; i<12+16*u16(4); i+=16) {
    if (font.toString('ascii',i,i+4) !== 'cmap') continue;
    cmap=u32(i+8);
    limit=cmap+u32(i+12);
    break;
  }
  requireValid(cmap>=0 && limit<=font.length && cmap+4<=limit, 'Typography font has invalid cmap');
  const subtables: {offset: number; format: number; end: number}[] = [];
  for (let i=cmap+4; i<cmap+4+8*u16(cmap+2); i+=8) {
    requireValid(i+8<=limit, 'Truncated cmap record');
    const platform=u16(i), encoding=u16(i+2), offset=cmap+u32(i+4);
    if (platform!==0 && !(platform===3 && (encoding===1 || encoding===10))) continue;
    requireValid(offset+8<=limit, 'Invalid cmap offset');
    const format=u16(offset);
    if (format!==4 && format!==12) continue;
    const end=offset+(format===4 ? u16(offset+2) : u32(offset+4));
    requireValid(end<=limit && end>=offset+16, 'Truncated cmap table');
    subtables.push({offset,format,end});
  }
  requireValid(subtables.length>0, 'No Unicode font mapping');
  return (text: string) => [...text].every(char => {
    if (char==='\n') return true;
    const code=char.codePointAt(0)!;
    return subtables.some(({offset,format,end}) => {
      if (format===12) {
        for (let pos=offset+16; pos+12<=end; pos+=12) {
          const start=u32(pos);
          if (code<start) return false;
          if (code<=u32(pos+4)) return u32(pos+8)+code-start!==0;
        }
        return false;
      }
      if (code>0xffff) return false;
      const count=u16(offset+6)/2;
      requireValid(Number.isInteger(count) && offset+16+8*count<=end, 'Invalid format 4 cmap');
      for (let s=0; s<count; s++) {
        const last=u16(offset+14+s*2);
        if (code>last) continue;
        const first=u16(offset+16+2*count+s*2);
        if (code<first) return false;
        const delta=u16(offset+16+4*count+s*2), range=offset+16+6*count+s*2;
        if (!u16(range)) return ((code+delta)&0xffff)!==0;
        const index=range+u16(range)+(code-first)*2;
        if (index+2>end) return false;
        const glyph=u16(index);
        return glyph!==0 && ((glyph+delta)&0xffff)!==0;
      }
      return false;
    });
  });
}
