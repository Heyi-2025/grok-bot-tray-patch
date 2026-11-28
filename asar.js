const fs=require('fs'),crypto=require('crypto');

function parse(buf){
  const headerSize=buf.readUInt32LE(4);
  const jsonSize=buf.readUInt32LE(12);
  const header=JSON.parse(buf.slice(16,16+jsonSize).toString('utf8'));
  const base=8+headerSize;
  return {header,base,buf,headerSize,jsonSize};
}

function listFiles(header){
  const out=[];
  (function walk(node,rel){
    for(const [name,e] of Object.entries(node.files||{})){
      const p=rel?rel+'/'+name:name;
      if(e.files) walk(e,p);
      else out.push({path:p,entry:e});
    }
  })(header,'');
  return out;
}

function sha256(buf){return crypto.createHash('sha256').update(buf).digest('hex');}

function integrityFor(buf){
  const blockSize=4194304;
  const blocks=[];
  for(let i=0;i<Math.max(1,Math.ceil(buf.length/blockSize));i++){
    blocks.push(sha256(buf.slice(i*blockSize,(i+1)*blockSize)));
  }
  return {algorithm:'SHA256',hash:sha256(buf),blockSize,blocks};
}

// replacements: Map<path, Buffer>
function repack(origBuf, replacements){
  const {header,base}=parse(origBuf);
  const files=listFiles(header);
  const chunks=[];
  let offset=0;
  const newHeader=JSON.parse(JSON.stringify(header));
  const entries=new Map(files.map(f=>[f.path,f.entry]));
  const newEntries=new Map();
  (function walk(node,rel){
    for(const [name,e] of Object.entries(node.files||{})){
      const p=rel?rel+'/'+name:name;
      if(e.files){walk(e,p);continue;}
      if(e.unpacked||e.link) continue;
      let data;
      if(replacements.has(p)) data=replacements.get(p);
      else data=origBuf.slice(base+Number(e.offset), base+Number(e.offset)+Number(e.size));
      if(replacements.has(p)||data.length!==e.size){
        e.size=data.length;
        e.integrity=integrityFor(data);
      }
      e.offset=String(offset);
      chunks.push(data);
      offset+=data.length;
      newEntries.set(p,e);
    }
  })(newHeader,'');

  const json=Buffer.from(JSON.stringify(newHeader),'utf8');
  const pad=(4-((4+json.length)%4))%4;
  const payload=Buffer.concat([Buffer.alloc(4),json,Buffer.alloc(pad)]);
  payload.writeUInt32LE(json.length,0);
  const headerBuf=Buffer.concat([Buffer.alloc(4),payload]);
  headerBuf.writeUInt32LE(payload.length,0);
  const sizeBuf=Buffer.alloc(8);
  sizeBuf.writeUInt32LE(4,0);
  sizeBuf.writeUInt32LE(headerBuf.length,4);

  return Buffer.concat([sizeBuf,headerBuf,...chunks]);
}

module.exports={parse,listFiles,repack,integrityFor};
