/* Local document text extraction. Only the main Word XML entry is inflated. */
(() => {
  'use strict';
  const limit = 48000;
  const xmlLimit = 4 * 1024 * 1024;
  const decode = bytes => new TextDecoder('utf-8', {fatal:true}).decode(bytes);
  const word = new Set(['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main']);
  function validate(text) {
    if (!text.trim()) throw new Error('原稿正文为空。扫描版 Word 请先识别文字。');
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ud800-\udfff]/u.test(text)) throw new Error('文稿包含无效字符，请使用 UTF-8 文本或 DOCX。');
    if ([...text].length > limit) throw new Error('原稿超过 48,000 字，请按章节拆分再导入。');
    return text;
  }
  async function inflate(bytes, size, method) {
    if (size > xmlLimit) throw new Error('Word 正文解压后超过 4 MB，请缩短后再导入。');
    if (method===0 && bytes.length===size) return bytes;
    if (method!==8) throw new Error('这个 DOCX 使用了不支持的压缩格式。');
    if (typeof DecompressionStream==='undefined') throw new Error('当前浏览器无法解压 DOCX，请另存为 UTF-8 TXT。');
    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const output=new Uint8Array(size); let written=0;
    try {
      for (;;) {
        const {value,done}=await reader.read(); if(done)break;
        if(written+value.length>size) throw new Error('Word 正文长度异常。');
        output.set(value,written);written+=value.length;
      }
    } finally { await reader.cancel().catch(()=>{}); }
    if(written!==size)throw new Error('Word 文档不完整。');
    return output;
  }
  async function readWord(bytes) {
    const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=offset=>data.getUint16(offset,true),u32=offset=>data.getUint32(offset,true);
    let end=bytes.length-22;
    for(;end>=Math.max(0,bytes.length-65557);end--)if(u32(end)===0x06054b50 && end+22+u16(end+20)===bytes.length)break;
    if(end<0 || end<bytes.length-65557 || u16(end+4)||u16(end+6))throw new Error('不是可读取的标准 DOCX 文档。');
    const count=u16(end+10),central=u32(end+16),centralEnd=central+u32(end+12);
    if(count>8192 || centralEnd>end)throw new Error('Word 文件目录异常。');
    for(let offset=central,i=0;i<count;i++){
      if(offset+46>centralEnd || u32(offset)!==0x02014b50)throw new Error('Word 文件目录不完整。');
      const len=u16(offset+28),extra=u16(offset+30),comment=u16(offset+32),next=offset+46+len+extra+comment;
      if(next>centralEnd)throw new Error('Word 文件目录不完整。');
      if(new TextDecoder().decode(bytes.subarray(offset+46,offset+46+len))==='word/document.xml'){
        const local=u32(offset+42),size=u32(offset+24),compressed=u32(offset+20),method=u16(offset+10);
        if((u16(offset+8)&1)||local+30>central||u32(local)!==0x04034b50)throw new Error('加密或损坏的 Word 文件无法读取。');
        const start=local+30+u16(local+26)+u16(local+28);
        if(start+compressed>central)throw new Error('Word 正文不完整。');
        const xml=decode(await inflate(bytes.subarray(start,start+compressed),size,method));
        if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw new Error('该 Word 文档含不支持的 XML 声明。');
        const doc=new DOMParser().parseFromString(xml,'application/xml');
        if(doc.getElementsByTagName('parsererror').length || !word.has(doc.documentElement.namespaceURI))throw new Error('Word 正文 XML 无法解析。');
        const pieces=[]; const walk=doc.createTreeWalker(doc.documentElement,NodeFilter.SHOW_ELEMENT);let node;
        while((node=walk.nextNode())){
          if(!word.has(node.namespaceURI))continue;
          if(node.localName==='p' && pieces.length)pieces.push('\n');
          else if(node.localName==='t')pieces.push(node.textContent);
          else if(node.localName==='tab')pieces.push('\t');
          else if(['br','cr'].includes(node.localName))pieces.push('\n');
        }
        return pieces.join('');
      }
      offset=next;
    }
    throw new Error('未找到 Word 文档正文。请打开文件并另存为 DOCX。');
  }
  async function read(file) {
    const ext=file.name.split('.').pop().toLowerCase();
    if(!['txt','md','docx'].includes(ext))throw new Error('支持 TXT、MD、DOCX 三种格式。');
    if(file.size>8*1024*1024)throw new Error('文件超过 8 MB，请按章节拆分再导入。');
    if(ext!=='docx'&&file.size>4*limit+3)throw new Error('原稿超过 48,000 字，请按章节拆分再导入。');
    const bytes=new Uint8Array(await file.arrayBuffer());
    try {return validate((ext==='docx'?await readWord(bytes):decode(bytes)).replace(/\r\n?/g,'\n'));}
    catch(error){if(error instanceof TypeError || error instanceof RangeError)throw new Error(ext==='docx'?'Word 文件损坏或编码无法读取。':'文件不是 UTF-8 编码，请另存为 UTF-8 后再导入。');throw error;}
  }
  window.StudioScriptFile={read,validate,limit};
})();
